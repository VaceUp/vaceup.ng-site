"""Settle payments Paystack captured but this server never recorded.

The webhook and the return page confirm a payment within seconds of it
happening. This command is the backstop for when neither reaches us: the buyer
closed the tab, the webhook is not registered on the Paystack dashboard, or
Paystack's own retries ran out while the endpoint was unreachable. Every row it
settles goes through the same idempotent verification as the live paths, so
running it repeatedly never double-enrols or double-counts.

Safe on a schedule; it only asks the provider a question and writes the answer.
"""
from __future__ import annotations

from datetime import timedelta
import re

from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from apps.core.exceptions import DomainError, PaymentProviderUnavailable
from apps.payments.gateway import get_gateway, to_minor_unit
from apps.payments.models import Payment
from apps.payments.services import (
    RECHECKABLE_STATUSES, payment_verification_mismatch, reconcile_payments, verify_payment,
)


class Command(BaseCommand):
    help = (
        "Ask Paystack about payments that are not marked successful and enrol "
        "anyone whose money was captured. Idempotent; safe to run on a schedule."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--days", type=int, default=30,
            help="Only payments created in the last N days (default 30).",
        )
        parser.add_argument(
            "--limit", type=int, default=200,
            help="Maximum payments checked in one run (default 200).",
        )
        parser.add_argument(
            "--min-age", type=int, default=60,
            help="Skip payments checked in the last N minutes (default 60).",
        )
        parser.add_argument(
            "--dry-run", action="store_true",
            help="List what would be checked without calling Paystack.",
        )
        parser.add_argument(
            "--reference", help="Check one exact payment reference, regardless of its age.",
        )
        parser.add_argument(
            "--inspect", action="store_true",
            help="With --reference, compare the order to Paystack without updating records.",
        )

    def handle(self, *args, **options):
        if options["inspect"] and (not options["reference"] or options["dry_run"]):
            raise CommandError("--inspect requires --reference and cannot be combined with --dry-run.")
        if options["reference"]:
            return self._check_reference(options["reference"], options)

        since = timezone.now() - timedelta(days=options["days"])
        payments = list(
            Payment.objects.filter(
                created_at__gte=since,
                status__in=RECHECKABLE_STATUSES,
                updated_at__lt=timezone.now() - timedelta(minutes=options["min_age"]),
            )
            .select_related("student")
            .order_by("-created_at")[:options["limit"]]
        )
        if not payments:
            self.stdout.write("No unsettled payments in the window.")
            return

        if options["dry_run"]:
            for payment in payments:
                self.stdout.write(
                    f"{payment.reference} {payment.status} {payment.amount} "
                    f"{payment.currency} {payment.student.email}"
                )
            self.stdout.write(
                f"{len(payments)} unsettled payment(s) would be checked."
            )
            return

        try:
            repaired = reconcile_payments(payments)
        except PaymentProviderUnavailable:
            self.stderr.write(
                "Paystack became unreachable. Earlier payments may have been confirmed. Run again shortly."
            )
            return

        unsettled = list(
            Payment.objects.filter(pk__in=[payment.pk for payment in payments])
            .exclude(status=Payment.Status.SUCCESS)
            .select_related("student")
        )
        self.stdout.write(self.style.SUCCESS(
            f"Checked {len(payments)} payment(s): {repaired} confirmed and "
            f"enrolled, {len(unsettled)} still unsettled."
        ))
        for payment in unsettled[:20]:
            self.stdout.write(
                f"  {payment.reference} {payment.status} {payment.amount} "
                f"{payment.currency} {payment.student.email}"
            )

    def _check_reference(self, reference, options):
        if not re.fullmatch(r"[A-Za-z0-9._=\-]{1,64}", reference):
            raise CommandError("Invalid payment reference.")
        payment = Payment.objects.filter(reference=reference).first()
        if payment is None or payment.reference != reference:
            raise CommandError("No VaceUp payment has that exact reference.")

        self.stdout.write(
            f"VaceUp status: {payment.status}, pricing version: {payment.pricing_version}, "
            f"expected: {to_minor_unit(payment.amount)} {payment.currency} (minor units)"
        )
        if options["dry_run"]:
            return
        if options["inspect"]:
            try:
                data = get_gateway().verify(reference=reference)
            except DomainError as error:
                raise CommandError(f"Paystack lookup failed ({error.code}).") from None
            provider_status = str(data.get("status") or "unknown").lower()
            self.stdout.write(f"Paystack status: {provider_status}")
            for field in ("amount", "requested_amount", "fees"):
                value = data.get(field)
                self.stdout.write(f"Paystack {field}: {value if type(value) is int else 'missing or invalid'}")
            self.stdout.write(f"Currency matches: {str(data.get('currency') or '').upper() == payment.currency}")
            self.stdout.write(f"Reference matches: {data.get('reference') == reference}")
            if provider_status == "success":
                mismatch = payment_verification_mismatch(payment, data)
                self.stdout.write(f"Order comparison: {mismatch or 'matched'}")
            return

        try:
            confirmed = verify_payment(reference=reference)
        except DomainError as error:
            raise CommandError(error.detail) from None
        if confirmed.status != Payment.Status.SUCCESS:
            raise CommandError(f"Payment is still {confirmed.status}. No enrollment was granted by this check.")
        self.stdout.write(self.style.SUCCESS("Payment confirmed. Existing checkout reconciled."))
