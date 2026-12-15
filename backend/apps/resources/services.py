import logging
from urllib.parse import urlsplit

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.core.exceptions import PaymentFailed, PaymentProviderUnavailable
from apps.courses.models import Course
from apps.liveclasses.services import course_access_is_current
from apps.payments.gateway import get_gateway
from apps.payments.services import payment_verification_mismatch
from apps.resources.models import ResourceOrder

logger = logging.getLogger(__name__)
OPEN_STATUSES = {"pending", "ongoing", "processing", "queued"}


def eligible_course_ids(user, courses=None):
    if not user or not user.is_authenticated or not user.is_active or not user.is_student:
        return []
    if courses is None:
        courses = Course.objects.all()
    enrolled = courses.filter(enrollments__student=user, enrollments__status__in=("active", "completed")).distinct()
    return [course.pk for course in enrolled if course_access_is_current(user=user, course=course)]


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
