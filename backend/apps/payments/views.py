"""Payment endpoints: initialize, verify, list, and the Paystack webhook."""
import json

from django.conf import settings
from django.contrib.auth import get_user_model
from django.http import HttpResponse
from django.views.decorators.csrf import csrf_exempt
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import (
    action,
    api_view,
    authentication_classes,
    permission_classes,
    throttle_classes,
)
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from apps.cart.models import Cart, CartItem
from apps.cart.serializers import CartSerializer
from apps.courses.models import Course
from apps.core.exceptions import AlreadyExists
from apps.core.throttling import DatabaseScopedRateThrottle
from apps.enrollment.models import Enrollment
from apps.enrollment.services import grant_enrollment
from apps.payments import services
from apps.payments.gateway import get_gateway, verify_signature
from apps.payments.models import Payment
from apps.payments.serializers import (
    CartCheckoutSerializer,
    CartVerifyPaymentSerializer,
    InitializePaymentSerializer,
    PaymentSerializer,
    VerifyPaymentSerializer,
)

User = get_user_model()


class IsStudent(IsAuthenticated):
    def has_permission(self, request, view):
        return bool(
            super().has_permission(request, view) and request.user.is_student
        )


class PaymentViewSet(
    mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet
):
    """A student's own payments, plus initialize + verify actions."""

    permission_classes = [IsStudent]
    serializer_class = PaymentSerializer
    lookup_field = "reference"

    def get_queryset(self):
        return Payment.objects.filter(student=self.request.user).select_related(
            "course"
        )

    @action(detail=False, methods=["post"])
    def initialize(self, request):
        """POST /payments/initialize/ {course} -> authorization_url to redirect to."""
        serializer = InitializePaymentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payment = services.initialize_payment(
            student=request.user, course=serializer.validated_data["course"],
            expected_total=serializer.validated_data.get("expected_total"),
            intake_id=serializer.validated_data.get("intake"),
            installment_number=serializer.validated_data.get("installment_number", 1),
        )
        return Response(
            PaymentSerializer(payment).data, status=status.HTTP_201_CREATED
        )

    @action(detail=False, methods=["post"])
    def verify(self, request):
        """POST /payments/verify/ {reference} -> confirm + enrol on success."""
        serializer = VerifyPaymentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payment = services.verify_payment(
            reference=serializer.validated_data["reference"], student=request.user
        )
        return Response(PaymentSerializer(payment).data)

    @action(detail=False, methods=["post"])
    def checkout(self, request):
        """POST /payments/checkout/ {cart_items: [id...]} -> authorization_url."""
        serializer = CartCheckoutSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)

        payment = services.checkout_cart(student=request.user, item_ids=serializer.validated_data["cart_items"], expected_total=serializer.validated_data.get("expected_total"))
        if payment is None:
            return Response({"detail": "Free courses enrolled successfully."}, status=status.HTTP_200_OK)

        return Response(PaymentSerializer(payment).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"])
    def verify_cart(self, request):
        """POST /payments/verify-cart/ {reference} -> confirm cart payment + enrol."""
        serializer = CartVerifyPaymentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payment = services.verify_payment(
            reference=serializer.validated_data["reference"], student=request.user
        )
        return Response(PaymentSerializer(payment).data)


@csrf_exempt
@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([DatabaseScopedRateThrottle])
def paystack_webhook(request):
    """Paystack server-to-server webhook.

    No session auth — authenticity is proven by the HMAC-SHA512 signature over
    the raw body. Always returns 200 fast so Paystack doesn't retry a processed
    event; the heavy lifting (server-side re-verify + enrol) is idempotent.
    """
    request.throttle_scope = "payment_webhook"
    raw = request.body
    signature = request.META.get("HTTP_X_PAYSTACK_SIGNATURE")
    if not verify_signature(raw, signature):
        return HttpResponse(status=401)
    try:
        event = json.loads(raw.decode() or "{}")
    except (ValueError, UnicodeDecodeError):
        return HttpResponse(status=400)

    if isinstance(event, dict) and event.get("event") == "charge.success" and isinstance(event.get("data"), dict):
        reference = event["data"].get("reference")
        if isinstance(reference, str) and reference.startswith("resource_"):
            from apps.resources.services import handle_resource_webhook
            handle_resource_webhook(reference)
            return HttpResponse(status=200)
    services.handle_webhook_event(event)
    return HttpResponse(status=200)


# ScopedRateThrottle reads the scope from the view, not the request.
paystack_webhook.throttle_scope = "payment_webhook"
