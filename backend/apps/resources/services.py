import logging
from calendar import monthrange
from datetime import timedelta
from urllib.parse import urlsplit

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.core.exceptions import PaymentFailed, PaymentProviderUnavailable
from apps.enrollment.models import Enrollment
from apps.payments.models import Payment
from apps.payments.gateway import get_gateway
from apps.payments.services import payment_verification_mismatch
from apps.resources.models import ResourceOrder

logger = logging.getLogger(__name__)
OPEN_STATUSES = {"pending", "ongoing", "processing", "queued"}


def add_months(day, months):
    year, month = divmod(day.year * 12 + day.month - 1 + months, 12)
    month += 1
    return day.replace(year=year, month=month, day=min(day.day, monthrange(year, month)[1]))


def library_window(enrollment):
    start = enrollment.library_access_starts_on
    end = enrollment.library_access_ends_on
    if start and end:
        return start, end
    if enrollment.intake:
        return enrollment.intake.starts_on, enrollment.intake.ends_on
    if enrollment.course.duration_months:
        start = timezone.localtime(enrollment.enrolled_at).date()
        return start, add_months(start, enrollment.course.duration_months) - timedelta(days=1)
    return None, None


def eligible_course_ids(user, courses=None):
    if not user or not user.is_authenticated or not user.is_active or not user.is_student:
        return set()
    today = timezone.localdate()
    enrollments = Enrollment.objects.filter(student=user, status=Enrollment.Status.ACTIVE, completed_at__isnull=True)
    if courses is not None:
        enrollments = enrollments.filter(course__in=courses)
    current = []
    for enrollment in enrollments.select_related("intake", "course"):
        start, end = library_window(enrollment)
        if start and end and start <= today <= end:
            current.append((enrollment, start, end))
    if not current:
        return set()

    payments_by_programme = {}
    successful = (Payment.objects.filter(student=user, status=Payment.Status.SUCCESS, amount__gt=0)
                  .prefetch_related("items"))
    for payment in successful:
        items = list(payment.items.all())
        course_ids = [item.course_id for item in items if item.amount > 0] if items else [payment.course_id]
        for course_id in course_ids:
            key = (course_id, payment.intake_id)
            payments_by_programme.setdefault(key, set()).add((payment.installment_total, payment.installment_number))

    eligible = set()
    for enrollment, start, end in current:
        installments = payments_by_programme.get((enrollment.course_id, enrollment.intake_id), set())
        final_month = max(start, add_months(end + timedelta(days=1), -1))
        if (1, 1) in installments or (
            (2, 1) in installments and ((2, 2) in installments or today < final_month)
        ):
            eligible.add(enrollment.course_id)
    return eligible


def included_for(user, resource):
    return bool(eligible_course_ids(user, resource.courses.all()))


def initialize_resource_order(*, resource, email, access_key, expected_total):
    if resource.price != expected_total:
        raise ValidationError("The resource price changed. Refresh the library and review the new price.")
    # Keep the reference even if initialization times out after Paystack
    # receives the request. A retry must use the same reference.
    order, _ = ResourceOrder.objects.get_or_create(
        access_key=access_key, defaults={"resource": resource, "email": email,
                                       "amount": resource.price, "currency": settings.PAYMENT_CURRENCY.upper()},
    )
    return _prepare_payment(order, resource, email, expected_total)


@transaction.atomic
def _prepare_payment(order, resource, email, expected_total):
    order = ResourceOrder.objects.select_for_update().get(pk=order.pk)
    if order.resource_id != resource.pk or order.email != email:
        raise PaymentFailed("This checkout belongs to another order. Start again from the resource page.")
    if order.paid_at:
        return order
    if order.amount != expected_total:
        raise PaymentFailed("The price changed since you started checkout. Check your previous payment or contact the academy.")
    if order.authorization_url:
        data = get_gateway().verify(reference=order.reference)
        state = data.get("status")
        if state == "success":
            if payment_verification_mismatch(order, data):
                raise PaymentFailed("This payment needs review. Do not pay again. Contact the academy.")
            order.mark_paid()
        elif state in {"abandoned", "failed"}:
            raise PaymentFailed("This checkout closed. Start again only if your account was not debited.",
                                code="resource_checkout_closed")
        return order
    base = settings.FRONTEND_BASE_URL.rstrip("/")
    result = get_gateway().initialize(
        reference=order.reference, amount=order.amount, email=order.email,
        callback_url=f"{base}/resources/receipt/",
    )
    url = result.get("authorization_url", "")
    parsed = urlsplit(url)
    if parsed.scheme != "https" or parsed.netloc != "checkout.paystack.com":
        raise PaymentProviderUnavailable("Paystack did not provide a usable checkout link.")
    order.authorization_url = url
    order.save(update_fields=["authorization_url", "updated_at"])
    return order


@transaction.atomic
def email_resource_receipt(order_id):
    order = ResourceOrder.objects.select_for_update().select_related("resource").get(pk=order_id)
    if not order.paid_at or order.emailed_at:
        return
    base = settings.FRONTEND_BASE_URL.rstrip("/")
    link = f"{base}/resources/receipt/?reference={order.reference}#access={order.access_key}"
    if send_mail("Your VaceUp resource receipt",
                 f"Your payment for {order.resource.title} is confirmed.\n\n"
                 f"Open your resource: {link}\n\nKeep this link private.\n"
                 f"Payment reference: {order.reference}", None, [order.email]):
        order.emailed_at = timezone.now()
        order.save(update_fields=["emailed_at", "updated_at"])


def verify_resource_order(order):
    with transaction.atomic():
        order = ResourceOrder.objects.select_for_update().get(pk=order.pk)
        if not order.paid_at:
            data = get_gateway().verify(reference=order.reference)
            state = data.get("status")
            if state in OPEN_STATUSES:
                return order
            if state != "success" or payment_verification_mismatch(order, data):
                raise PaymentFailed("This purchase could not be confirmed. If you were debited, share the payment reference with support.")
            order.mark_paid()
    try:
        email_resource_receipt(order.pk)
    except Exception:
        # A mail outage must not invalidate a captured payment. A later
        # callback or verification can retry receipt delivery.
        logger.exception("Resource receipt delivery failed for order %s", order.pk)
    return order


def handle_resource_webhook(reference):
    order = ResourceOrder.objects.filter(reference=reference).first()
    if order and not verify_resource_order(order).paid_at:
        raise PaymentProviderUnavailable("Paystack verification is still processing.")
