"""Tests for the Paystack payment flow (gateway mocked; no network)."""
import hashlib
import hmac
import json
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.courses.models import Category, Course, Lesson, Module
from apps.enrollment.models import Enrollment
from apps.payments.models import Payment
from apps.website.models import AcademyIntake, CohortRegistration

User = get_user_model()

INIT = "/api/v1/payments/initialize/"
VERIFY = "/api/v1/payments/verify/"
WEBHOOK = "/api/v1/payments/webhook/"
SECRET = "sk_test_secret"


class FakeGateway:
    def __init__(self, verify_data=None):
        self.verify_data = verify_data or {}

    def initialize(self, *, reference, amount, email, callback_url=None):
        return {"authorization_url": f"https://pay/{reference}",
                "access_code": "acc_123"}

    def verify(self, *, reference):
        return {"reference": reference, **self.verify_data}


def success_data(amount_kobo=500000):
    return {"status": "success", "amount": amount_kobo, "currency": "NGN"}


@override_settings(SECURE_SSL_REDIRECT=False, PAYSTACK_SECRET_KEY=SECRET)
class PaymentTests(APITestCase):
    def setUp(self):
        from django.core.cache import cache
        cache.clear()
        self.instr = User.objects.create_user(
            email="i@vaceup.ng", password="x", full_name="Ins",
            role=User.Role.INSTRUCTOR, is_active=True)
        self.student = User.objects.create_user(
            email="s@vaceup.ng", password="x", full_name="Stud",
            role=User.Role.STUDENT, is_active=True)
        self.other = User.objects.create_user(
            email="o@vaceup.ng", password="x", full_name="Other",
            role=User.Role.STUDENT, is_active=True)
        self.cat = Category.objects.create(name="Cat")
        self.paid = Course.objects.create(
            title="Paid", category=self.cat, instructor=self.instr,
            price=Decimal("5000.00"), is_published=True)
        m = Module.objects.create(course=self.paid, title="M", order=1)
        Lesson.objects.create(module=m, title="L1", order=1)
        self.free = Course.objects.create(
            title="Free", category=self.cat, instructor=self.instr,
            price=Decimal("0.00"), is_published=True)

    # --- initialize ---------------------------------------------------------
    def test_admission_installments_keep_the_intake_and_require_verified_first_payment(self):
        self.client.force_authenticate(self.student)
        self.paid.installment_eligible = True
        self.paid.installment_first_amount = Decimal("3000.00")
        self.paid.installment_final_amount = Decimal("2000.00")
        self.paid.save()
        today = timezone.localdate()
        intake = AcademyIntake.objects.create(title="Test admission", starts_on=today,
            ends_on=today + timedelta(days=90), is_active=True, all_courses=True)
        registration = CohortRegistration.objects.create(intake=intake, course=self.paid,
            email=self.student.email, full_name="Test Student", phone="08012345678")
        payload = {"course": self.paid.pk, "intake": intake.pk}
        with patch("apps.payments.services.get_gateway", return_value=FakeGateway()) as gateway:
            self.assertEqual(self.client.post(INIT, {**payload, "intake": intake.pk + 1000}, format="json").status_code, 400)
            self.assertEqual(self.client.post(INIT, {**payload, "installment_number": 2}, format="json").status_code, 400)
            gateway.assert_not_called()
            first = self.client.post(INIT, {**payload, "expected_total": "3000.00"}, format="json")
        self.assertEqual(first.status_code, 201, first.data)
        self.assertFalse(Enrollment.objects.filter(student=self.student, intake=intake).exists())
        with patch("apps.payments.services.get_gateway", return_value=FakeGateway(success_data(300000))):
            result = self.client.post(VERIFY, {"reference": first.data["reference"]}, format="json")
        self.assertEqual(result.status_code, 200, result.data)
        self.assertTrue(Enrollment.objects.filter(student=self.student, course=self.paid, intake=intake).exists())
        registration.refresh_from_db()
        self.assertEqual(registration.user_id, self.student.pk)
        row = self.client.get("/api/v1/dashboard/admissions/").data["results"][0]
        self.assertEqual(row["installment_number"], 2)
        with patch("apps.payments.services.get_gateway", return_value=FakeGateway()):
            final = self.client.post(INIT, {**payload, "installment_number": 2, "expected_total": "2000.00"}, format="json")
        self.assertEqual(final.status_code, 201, final.data)
        self.assertEqual(Payment.objects.get(reference=final.data["reference"]).intake_id, intake.pk)
        with patch("apps.payments.services.get_gateway", return_value=FakeGateway(success_data(200000))):
            result = self.client.post(VERIFY, {"reference": final.data["reference"]}, format="json")
        self.assertEqual(result.status_code, 200, result.data)
        self.assertIsNone(self.client.get("/api/v1/dashboard/admissions/").data["results"][0]["installment_number"])
        with patch("apps.payments.services.get_gateway") as gateway:
            repeated = self.client.post(INIT, {**payload, "installment_number": 2}, format="json")
            gateway.assert_not_called()
        self.assertEqual(repeated.data["reference"], final.data["reference"])

    def test_initialize_returns_authorization_url(self):
        self.client.force_authenticate(self.student)
        with patch("apps.payments.services.get_gateway",
                   return_value=FakeGateway()):
            r = self.client.post(INIT, {"course": self.paid.id}, format="json")
        self.assertEqual(r.status_code, 201)
        self.assertTrue(r.data["authorization_url"])
        self.assertEqual(r.data["status"], "pending")
        self.assertEqual(Payment.objects.filter(student=self.student).count(), 1)

    def test_initialize_reuses_an_attempt_the_provider_still_holds_open(self):
        self.client.force_authenticate(self.student)
        with patch("apps.payments.services.get_gateway",
                   return_value=FakeGateway({"status": "ongoing"})):
            r1 = self.client.post(INIT, {"course": self.paid.id}, format="json")
            r2 = self.client.post(INIT, {"course": self.paid.id}, format="json")
        self.assertEqual(r1.data["reference"], r2.data["reference"])
        self.assertEqual(Payment.objects.filter(student=self.student).count(), 1)

    def test_initialize_does_not_reuse_a_link_whose_payment_completed(self):
        """A paid attempt with a missed webhook must enrol, not offer a dead link."""
        self.client.force_authenticate(self.student)
        with patch("apps.payments.services.get_gateway",
                   return_value=FakeGateway({"status": "ongoing"})):
            first = self.client.post(INIT, {"course": self.paid.id}, format="json")
        self.assertEqual(first.status_code, 201)

        paystack = {**success_data(507500), "requested_amount": 500000, "fees": 7500}
        with patch("apps.payments.services.get_gateway", return_value=FakeGateway(paystack)):
            second = self.client.post(INIT, {"course": self.paid.id}, format="json")

        self.assertEqual(second.status_code, 201)
        self.assertEqual(second.data["status"], "success")
        self.assertEqual(second.data["reference"], first.data["reference"])
        self.assertTrue(Enrollment.objects.filter(
            student=self.student, course=self.paid).exists())
        self.assertEqual(Payment.objects.count(), 1)

    def test_checkout_does_not_issue_another_charge_for_a_captured_mismatch(self):
        self.client.force_authenticate(self.student)
        payload = {"course": self.paid.pk}
        with patch("apps.payments.services.get_gateway", return_value=FakeGateway()):
            first = self.client.post(INIT, payload, format="json")
        with patch("apps.payments.services.get_gateway", return_value=FakeGateway(success_data(500100))):
            mismatch = self.client.post(VERIFY, {"reference": first.data["reference"]}, format="json")
        with patch("apps.payments.services.get_gateway") as gateway:
            checkout = self.client.post(INIT, payload, format="json")
        gateway.assert_not_called()
        self.assertEqual(mismatch.status_code, 402)
        self.assertEqual(checkout.data["status"], Payment.Status.FAILED)
        self.assertEqual(checkout.data["reference"], first.data["reference"])
        self.assertEqual(Payment.objects.count(), 1)

    def test_initialize_replaces_a_dead_checkout_link(self):
        """Paystack starts a link once; an abandoned one gets a new reference."""
        self.client.force_authenticate(self.student)
        with patch("apps.payments.services.get_gateway",
                   return_value=FakeGateway({"status": "ongoing"})):
            first = self.client.post(INIT, {"course": self.paid.id}, format="json")
        with patch("apps.payments.services.get_gateway",
                   return_value=FakeGateway({"status": "abandoned"})):
            second = self.client.post(INIT, {"course": self.paid.id}, format="json")

        self.assertEqual(second.status_code, 201)
        self.assertNotEqual(second.data["reference"], first.data["reference"])
        self.assertEqual(second.data["status"], "pending")
        retired = Payment.objects.get(reference=first.data["reference"])
        self.assertEqual(retired.status, Payment.Status.ABANDONED)

    def test_initialize_free_course_rejected(self):
        self.client.force_authenticate(self.student)
        with patch("apps.payments.services.get_gateway",
                   return_value=FakeGateway()):
            r = self.client.post(INIT, {"course": self.free.id}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data["error"]["code"], "course_free")

    def test_initialize_already_enrolled_rejected(self):
        Enrollment.objects.create(student=self.student, course=self.paid)
        self.client.force_authenticate(self.student)
        with patch("apps.payments.services.get_gateway",
                   return_value=FakeGateway()):
            r = self.client.post(INIT, {"course": self.paid.id}, format="json")
        self.assertEqual(r.status_code, 409)

    def test_initialize_requires_student(self):
        self.client.force_authenticate(self.instr)
        r = self.client.post(INIT, {"course": self.paid.id}, format="json")
        self.assertEqual(r.status_code, 403)

    # --- verify -------------------------------------------------------------
    def _make_payment(self):
        return Payment.objects.create(
            student=self.student, course=self.paid, amount=Decimal("5000.00"))

    def test_verify_success_enrols_student(self):
        p = self._make_payment()
        self.client.force_authenticate(self.student)
        with patch("apps.payments.services.get_gateway",
                   return_value=FakeGateway(success_data())):
            r = self.client.post(VERIFY, {"reference": p.reference},
                                 format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["status"], "success")
        self.assertTrue(Enrollment.objects.filter(
            student=self.student, course=self.paid,
            status=Enrollment.Status.ACTIVE).exists())

    def test_verify_is_idempotent(self):
        p = self._make_payment()
        self.client.force_authenticate(self.student)
        with patch("apps.payments.services.get_gateway",
                   return_value=FakeGateway(success_data())):
            self.client.post(VERIFY, {"reference": p.reference}, format="json")
            self.client.post(VERIFY, {"reference": p.reference}, format="json")
        self.assertEqual(Enrollment.objects.filter(
            student=self.student, course=self.paid).count(), 1)

    def test_verify_recovers_failed_bank_transfer_with_matching_customer_fee(self):
        payment = self._make_payment()
        payment.mark_failed(gateway_response=success_data(507500))
        self.client.force_authenticate(self.student)
        paystack = {**success_data(507500), "requested_amount": 500000,
                    "fees": 7500, "channel": "bank_transfer"}
        with patch("apps.payments.services.get_gateway", return_value=FakeGateway(paystack)):
            response = self.client.post(VERIFY, {"reference": payment.reference}, format="json")
        payment.refresh_from_db()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(payment.status, Payment.Status.SUCCESS)
        self.assertEqual(payment.amount, Decimal("5000.00"))
        self.assertEqual(payment.gateway_response["amount"], 507500)
        self.assertTrue(Enrollment.objects.filter(student=self.student, course=self.paid).exists())

    def test_success_does_not_authorize_unexplained_amounts_or_another_order(self):
        self.client.force_authenticate(self.student)
        changes = (
            {"amount": 499999},
            {"requested_amount": None},
            {"requested_amount": 499999},
            {"fees": 7501},
            {"fees": "7500"},
            {"amount": 500000.9},
            {"currency": "USD"},
            {"reference": "another-order"},
        )
        for overrides in changes:
            with self.subTest(overrides=overrides):
                payment = self._make_payment()
                data = {**success_data(507500), "requested_amount": 500000, "fees": 7500, **overrides}
                with patch("apps.payments.services.get_gateway", return_value=FakeGateway(data)):
                    response = self.client.post(VERIFY, {"reference": payment.reference}, format="json")
                self.assertEqual(response.status_code, 402)
        self.assertFalse(Enrollment.objects.exists())

    def test_verify_amount_mismatch_fails(self):
        p = self._make_payment()
        self.client.force_authenticate(self.student)
        with patch("apps.payments.services.get_gateway",
                   return_value=FakeGateway(success_data(amount_kobo=100000))):
            r = self.client.post(VERIFY, {"reference": p.reference},
                                 format="json")
        self.assertEqual(r.status_code, 402)
        self.assertEqual(r.data["error"]["code"], "payment_failed")
        p.refresh_from_db()
        self.assertEqual(p.status, Payment.Status.FAILED)
        self.assertFalse(Enrollment.objects.filter(student=self.student).exists())

    def test_verify_unsuccessful_marks_abandoned(self):
        p = self._make_payment()
        self.client.force_authenticate(self.student)
        with patch("apps.payments.services.get_gateway",
                   return_value=FakeGateway({"status": "abandoned", "amount": 0})):
            r = self.client.post(VERIFY, {"reference": p.reference},
                                 format="json")
        self.assertEqual(r.status_code, 402)
        p.refresh_from_db()
        self.assertEqual(p.status, Payment.Status.ABANDONED)

    def test_verify_other_users_payment_is_404(self):
        p = self._make_payment()
        self.client.force_authenticate(self.other)
        with patch("apps.payments.services.get_gateway",
                   return_value=FakeGateway(success_data())):
            r = self.client.post(VERIFY, {"reference": p.reference},
                                 format="json")
        self.assertEqual(r.status_code, 404)

    # --- webhook ------------------------------------------------------------
    def _sign(self, body: bytes):
        return hmac.new(SECRET.encode(), body, hashlib.sha512).hexdigest()

    def test_webhook_success_enrols(self):
        p = self._make_payment()
        body = json.dumps({"event": "charge.success",
                           "data": {"reference": p.reference}}).encode()
        with patch("apps.payments.services.get_gateway",
                   return_value=FakeGateway(success_data())):
            r = self.client.post(
                WEBHOOK, data=body, content_type="application/json",
                HTTP_X_PAYSTACK_SIGNATURE=self._sign(body))
        self.assertEqual(r.status_code, 200)
        self.assertTrue(Enrollment.objects.filter(
            student=self.student, course=self.paid).exists())

    def test_webhook_retries_until_provider_confirms_the_transfer_and_fee(self):
        payment = self._make_payment()
        body = json.dumps({"event": "charge.success", "data": {"reference": payment.reference}}).encode()
        for data, status in (
            ({"status": "ongoing"}, 503),
            ({**success_data(507500), "requested_amount": 500000, "fees": 7500}, 200),
        ):
            with patch("apps.payments.services.get_gateway", return_value=FakeGateway(data)):
                response = self.client.post(
                    WEBHOOK, data=body, content_type="application/json",
                    HTTP_X_PAYSTACK_SIGNATURE=self._sign(body))
            self.assertEqual(response.status_code, status)
        self.assertEqual(Enrollment.objects.filter(student=self.student, course=self.paid).count(), 1)

    def test_webhook_bad_signature_rejected(self):
        p = self._make_payment()
        body = json.dumps({"event": "charge.success",
                           "data": {"reference": p.reference}}).encode()
        r = self.client.post(
            WEBHOOK, data=body, content_type="application/json",
            HTTP_X_PAYSTACK_SIGNATURE="deadbeef")
        self.assertEqual(r.status_code, 401)
        self.assertFalse(Enrollment.objects.filter(student=self.student).exists())
