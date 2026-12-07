"""Payment orchestration: initialize, verify, and handle webhooks.

Security invariants:
  * Amount and success are ALWAYS confirmed by calling Paystack's verify API
    server-side. Client- and webhook-reported values are never trusted.
  * Everything is idempotent and keyed on ``reference`` — a repeated verify or a
    replayed webhook never double-enrols or double-charges.
  * Enrollment is granted only through ``enrollment.services.grant_enrollment``.
"""
from __future__ import annotations

from decimal import Decimal
import hashlib
import json

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import NotFound, ValidationError

from apps.core.exceptions import AlreadyExists, DomainError, PaymentFailed, PaymentProviderUnavailable
from apps.enrollment.models import Enrollment
from apps.enrollment.services import grant_enrollment
from apps.enrollment.services import _capacity_check
from apps.website.models import AcademyIntake, CohortRegistration
from apps.payments.gateway import get_gateway, to_minor_unit
from apps.payments.models import Payment, PaymentItem


@transaction.atomic
def initialize_payment(*, student, course, expected_total=None, intake_id=None, installment_number=1):
    """Create a pending Payment and get a Paystack authorization URL.

    Idempotent-ish: an existing PENDING payment for the same (student, course)
    is reused rather than creating a duplicate.
    """
    get_user_model().objects.select_for_update().get(pk=student.pk)
    from apps.courses.models import Course
    course = Course.objects.select_for_update().get(pk=course.pk)
    if not course.is_published:
        raise DomainError("This course is not open for enrollment.",
                          code="not_available")
    if not course.price or course.price <= 0:
        raise DomainError("This course is free — enrol directly, no payment.",
                          code="course_free")
    intake = None
    if intake_id is not None:
        intake = AcademyIntake.objects.select_for_update().filter(pk=intake_id).first()
        if intake is None or (installment_number == 1 and (
            not intake.is_active or intake.is_archived or intake.ends_on < timezone.localdate()
        )):
            raise ValidationError("This admission is no longer open for checkout.")
    already = Enrollment.objects.filter(student=student, course=course, intake=intake).exists()
    if already and (installment_number != 2 or not course.installment_eligible):
        raise AlreadyExists("You are already enrolled in this course.")

    if installment_number == 2 and not course.installment_eligible:
        raise ValidationError("This course does not support installment payments.")
    if installment_number == 2:
        verified = Payment.objects.filter(student=student, course=course, intake=intake,
                                          status=Payment.Status.SUCCESS, installment_total=2)
        if not verified.filter(installment_number=1).exists():
            raise ValidationError("The first installment must be verified for this admission before paying the balance.")
        final = verified.filter(installment_number=2).first()
        if final:
            return final
    amount = course.price
    total_installments = 1
    if course.installment_eligible:
        total_installments = 2
        amount = course.installment_first_amount if installment_number == 1 else course.installment_final_amount
        if amount <= 0:
            raise ValidationError("Installment terms are not configured for this course. Contact admissions.")
    if intake and installment_number == 1:
        _capacity_check(course=course, intake=intake, student=student)
    _check_quote(amount, expected_total)
    return _initialize_order(student, [(course, amount)], intake=intake, installment_number=installment_number, installment_total=total_installments)


def _check_quote(total, expected_total):
    # Client values may reject a changed quote, never set the amount to charge.
    if expected_total is not None and total != expected_total:
        raise ValidationError("The course price has changed. Refresh checkout and review the updated total.")


# Statuses in which the provider still considers the checkout open, so its
# link can be handed to the learner again.
_OPEN_GATEWAY_STATUSES = {"pending", "ongoing", "processing", "queued"}
_PAYMENT_MISMATCH_MESSAGE = (
    "Paystack reported a successful charge, but its details need review. "
    "Do not pay again. Share this payment reference with support."
)


def payment_verification_mismatch(payment, data):
    """Return the first mismatch in a successful Paystack verification."""
    if data.get("reference") != payment.reference:
        return "reference"
    if str(data.get("currency") or "").upper() != payment.currency:
        return "currency"

    expected = to_minor_unit(payment.amount)
    paid = data.get("amount")
    if type(paid) is not int or paid <= 0:
        return "invalid_amount"
    if paid == expected:
        return None

    # When Paystack passes its fee to the payer, the gross charge exceeds
    # the original checkout total. Both its requested amount and the amount
    # after deducting its fee must independently match our order snapshot.
    requested = data.get("requested_amount")
    fees = data.get("fees")
    if (paid > expected and type(requested) is int and requested == expected
            and type(fees) is int and fees > 0 and paid - fees == expected):
        return None
    return "amount"


def _hand_back_attempt(payment):
    """Decide whether the stored checkout link can start a payment again.

    Paystack starts a checkout link only once; a link whose payment already
    completed answers "we could not start this transaction", and an abandoned
    session is just as final. Asking the provider first also repairs a payment
    that completed while the return page or webhook was missed — the learner
    is confirmed and enrolled instead of being sent to a dead link — and a
    mangled reference that the provider no longer knows is treated the same
    way. Returns ``None`` when a fresh link must be minted.
    """
    try:
        data = get_gateway().verify(reference=payment.reference)
    except PaymentProviderUnavailable:
        raise
    except PaymentFailed:
        return None
    gateway_status = (data.get("status") or "").lower()
    if gateway_status in _OPEN_GATEWAY_STATUSES:
        return payment
    if gateway_status != "success":
        return None

    if payment_verification_mismatch(payment, data):
        # A captured charge that does not match this order needs a human, not
        # a second charge attempt.
        payment.mark_failed(gateway_response=data)
        return payment
    payment.mark_success(gateway_response=data)
    _grant_enrollments_for_payment(payment)
    return payment


def _initialize_order(student, lines, *, intake=None, installment_number=1, installment_total=1):
    """Caller holds the student row lock for concurrent checkout serialization."""
    currency = settings.PAYMENT_CURRENCY.upper()
    fingerprint = hashlib.sha256(json.dumps(
        [currency, installment_number, intake.pk if intake else None, sorted((course.pk, format(Decimal(amount), ".2f")) for course, amount in lines)],
    ).encode()).hexdigest()
    # In one query, prefer captured mismatches (failed sorts before pending)
    # so a concurrent verification cannot move an attempt between two reads.
    payment = Payment.objects.filter(
        Q(status=Payment.Status.PENDING)
        | Q(status=Payment.Status.FAILED, gateway_response__status__iexact="success"),
        student=student, checkout_fingerprint=fingerprint, pricing_version=1,
    ).order_by("status", "-created_at").first()
    if payment is not None and payment.status == Payment.Status.FAILED:
        # A previous verify could have found a capture with a mismatch.
        # Keep the original reference available for reconciliation.
        return payment
    if payment is not None and payment.authorization_url:
        reused = _hand_back_attempt(payment)
        if reused is None:
            # Keep the attempt for the audit trail, but never offer its dead
            # link again. A late payment on it is still verified by reference.
            payment.mark_failed(
                status=Payment.Status.ABANDONED,
                gateway_response={"superseded": True, "reason": "A fresh checkout link was issued."},
            )
        payment = reused
    if payment is None:
        payment = Payment.objects.create(
            student=student, course=lines[0][0], amount=sum(amount for _, amount in lines),
            currency=currency, checkout_fingerprint=fingerprint, intake=intake,
            installment_number=installment_number, installment_total=installment_total,
        )
        PaymentItem.objects.bulk_create([
            PaymentItem(payment=payment, course=course, amount=amount, course_title=course.title)
            for course, amount in lines
        ])
    if payment.status != Payment.Status.PENDING or payment.authorization_url:
        # Settled (or needs support) while checking the old attempt: nothing
        # new should be charged.
        return payment
    data = get_gateway().initialize(
        reference=payment.reference,
        amount=payment.amount,
        email=student.email,
        callback_url=getattr(settings, "PAYSTACK_CALLBACK_URL", "") or None,
    )
    payment.authorization_url = data.get("authorization_url", "")
    payment.access_code = data.get("access_code", "")
    payment.save(update_fields=["authorization_url", "access_code", "updated_at"])
    return payment


@transaction.atomic
def checkout_cart(*, student, item_ids, expected_total=None):
    from apps.cart.models import CartItem
    get_user_model().objects.select_for_update().get(pk=student.pk)
    items = list(CartItem.objects.select_for_update().filter(
        cart__user=student, pk__in=item_ids,
    ).select_related("course"))
    if not items or len(items) != len(set(item_ids)):
        raise ValidationError("Some cart items no longer exist or do not belong to you.")
    if any(not item.course.is_published or item.effective_price < 0 for item in items):
        raise ValidationError("A selected course is unavailable. Refresh your cart.")
    if Enrollment.objects.filter(
        student=student, course_id__in=[item.course_id for item in items],
    ).exists():
        raise AlreadyExists("You already have an enrollment for a selected course. Contact support if it is suspended.")
    lines = [(item.course, item.effective_price) for item in items]
    _check_quote(sum(amount for _, amount in lines), expected_total)
    if sum(amount for _, amount in lines) == 0:
        for course, _ in lines:
            grant_enrollment(student=student, course=course)
        CartItem.objects.filter(cart__user=student, pk__in=item_ids).delete()
        return None
    return _initialize_order(student, lines)


def verify_payment(*, reference, student=None):
    """Confirm a payment with Paystack and grant enrollment on success.

    Idempotent: a payment already marked SUCCESS just re-confirms enrollment.
    Pass ``student`` to scope access to the owner (API path); omit for webhooks.

    Note: a failure is *persisted* (the payment is marked FAILED/ABANDONED) and
    then a ``PaymentFailed`` is raised — so the raise happens outside the write
    transaction, otherwise the rollback would undo the status change.
    """
    failure_message = None
    with transaction.atomic():
        payment = (
            Payment.objects.select_for_update()
            .filter(reference=reference)
            .select_related("course", "student")
            .first()
        )
        if payment is None or (
            student is not None and payment.student_id != student.id
        ):
            raise NotFound("Payment not found.")

        if payment.status == Payment.Status.SUCCESS:
            # Handle both single-course and cart-based payments
            if payment.pricing_version == 1:
                _grant_enrollments_for_payment(payment)
            return payment

        if payment.pricing_version != 1:
            raise PaymentFailed("This pre-upgrade payment requires support reconciliation. Do not pay again. Share the payment reference with support.")

        # Preserve recoverable pre-upgrade carts before replacing gateway data.
        legacy_ids = (payment.gateway_response or {}).get("cart_items")
        if legacy_ids and not payment.items.exists():
            from apps.cart.models import CartItem
            legacy = list(CartItem.objects.filter(pk__in=legacy_ids, cart__user_id=payment.student_id).select_related("course"))
            if len(legacy) != len(legacy_ids) or sum(item.effective_price for item in legacy) != payment.amount:
                raise PaymentFailed("This older cart payment requires support reconciliation. Do not pay again.")
            PaymentItem.objects.bulk_create([
                PaymentItem(payment=payment, course=item.course, course_title=item.course.title, amount=item.effective_price)
                for item in legacy
            ])

        data = get_gateway().verify(reference=reference)

        gateway_status = (data.get("status") or "").lower()

        if gateway_status in _OPEN_GATEWAY_STATUSES:
            payment.mark_failed(status=Payment.Status.PENDING, gateway_response=data)
            return payment
        if gateway_status != "success":
            new_status = (
                Payment.Status.ABANDONED
                if gateway_status == "abandoned"
                else Payment.Status.FAILED
            )
            payment.mark_failed(status=new_status, gateway_response=data)
            failure_message = f"Payment not successful (status: {gateway_status})."
        elif payment_verification_mismatch(payment, data):
            payment.mark_failed(gateway_response=data)
            failure_message = _PAYMENT_MISMATCH_MESSAGE
        else:
            payment.mark_success(gateway_response=data)
            _grant_enrollments_for_payment(payment)
            return payment

    # Committed the failure state above; now signal it to the caller.
    raise PaymentFailed(failure_message)


# Statuses worth asking the provider about again. A failed attempt can still have
# captured money (a return and webhook both missed, then a later attempt
# superseded it), so our stored status is never the final word — Paystack is.
RECHECKABLE_STATUSES = (
    Payment.Status.PENDING, Payment.Status.ABANDONED, Payment.Status.FAILED,
)


def reconcile_payments(payments) -> int:
    """Settle payments the provider has confirmed but this server has not.

    The return page and the webhook are the fast confirmation paths, but both
    can be missed: the buyer can close the tab, and a webhook is only delivered
    when it is registered on the Paystack dashboard. Re-running the normal
    idempotent ``verify_payment`` against the provider is what gives the learner
    access in those cases, without a second charge and without support.

    Returns the number of payments repaired to SUCCESS. Raises
    ``PaymentProviderUnavailable`` so callers can stop instead of retrying every
    row while the provider is down.
    """
    repaired = 0
    for payment in payments:
        if payment.status == Payment.Status.SUCCESS:
            continue
        try:
            settled = verify_payment(reference=payment.reference)
        except PaymentProviderUnavailable:
            raise
        except (PaymentFailed, NotFound, DomainError):
            # Marked or unverifiable — nothing left for this row.
            continue
        if settled.status == Payment.Status.SUCCESS:
            repaired += 1
    return repaired


def _grant_enrollments_for_payment(payment):
    """Grant enrollment(s) for a successful payment.
    
    Handles both single-course payments and cart-based payments
    (where cart item IDs are stored in gateway_response).
    """
    from apps.cart.models import CartItem
    lines = list(payment.items.select_related("course"))
    courses = [line.course for line in lines] if lines else [payment.course]
    for course in courses:
        existing = Enrollment.objects.filter(student=payment.student, course=course, intake=payment.intake).first()
        # Replayed successful callbacks must never reverse an admin suspension.
        if existing is None:
            grant_enrollment(student=payment.student, course=course, intake=payment.intake)
        CohortRegistration.objects.filter(
            intake=payment.intake,
            course=course,
            email__iexact=payment.student.email,
        ).exclude(status=CohortRegistration.Status.CLOSED).filter(Q(user=payment.student) | Q(user__isnull=True)).update(
            user=payment.student,
            status=CohortRegistration.Status.PAID,
            paid_at=payment.paid_at or timezone.now(),
            next_interest_reminder_at=None,
        )
    CartItem.objects.filter(cart__user=payment.student, course__in=courses).delete()


def handle_webhook_event(event: dict) -> None:
    """Process a signed Paystack webhook idempotently.

    We re-verify against Paystack (server-side truth) rather than trusting the
    webhook body. Unknown references / non-charge events are ignored.
    """
    if (event or {}).get("event") != "charge.success":
        return
    reference = (event.get("data") or {}).get("reference")
    if not reference:
        return
    try:
        payment = verify_payment(reference=reference)
    except PaymentProviderUnavailable:
        # Acknowledge only processed events. Paystack can retry temporary errors.
        raise
    except (PaymentFailed, NotFound, DomainError):
        # Already handled/marked; nothing else to do. Webhook still returns 200.
        return
    if payment.status == Payment.Status.PENDING:
        # charge.success arrived before the verify endpoint reflected it.
        raise PaymentProviderUnavailable("Paystack verification is still processing.")
