import hashlib
import hmac
import json
import tempfile
import uuid
from decimal import Decimal
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.files.storage import FileSystemStorage
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.test import APITestCase

from apps.courses.models import Category, Course
from apps.core.exceptions import PaymentProviderUnavailable
from apps.enrollment.models import Enrollment
from apps.resources.models import Resource, ResourceOrder


class ResourceTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        users = get_user_model().objects
        cls.admin = users.create_user(email="admin@example.test", password="unused", role="admin", is_active=True)
        tutor = users.create_user(email="tutor@example.test", password="unused", role="instructor", is_active=True)
        cls.student = users.create_user(email="student@example.test", password="unused", role="student", is_active=True)
        cls.outsider = users.create_user(email="other@example.test", password="unused", role="student", is_active=True)
        category = Category.objects.create(name="Spreadsheets")
        cls.course = Course.objects.create(title="Excel", category=category, instructor=tutor, is_published=True)
        cls.enrollment = Enrollment.objects.create(course=cls.course, student=cls.student)
        cls.resource = Resource.objects.create(title="Inventory project", kind="video", price=Decimal("5000.00"),
                                               preview_video="AbcDEfG1234", full_video="XyZ12345678",
                                               description="Practise an inventory workflow", instructions="Use the sample inventory.",
                                               is_published=True)
        cls.resource.courses.add(cls.course)

    def setUp(self):
        self.path = f"/api/v1/resources/{self.resource.pk}"

    def test_catalog_shows_preview_without_full_content_or_drafts(self):
        draft = Resource.objects.create(title="Draft", kind="file", price=100, description="Draft file")
        response = self.client.get("/api/v1/resources/")
        self.assertEqual(response.status_code, 200)
        card, = response.data["results"]
        self.assertEqual(card["summary"], self.resource.description)
        self.assertIsNone(card["cover_url"])
        self.assertEqual(card["preview_video"], self.resource.preview_video)
        self.assertNotIn("full_video", card)
        self.assertNotIn("instructions", card)
        self.assertEqual(self.client.get(f"/api/v1/resources/{draft.pk}/").status_code, 404)

    def test_admin_can_add_and_replace_cover_on_published_resource(self):
        def cover(name):
            contents = BytesIO()
            Image.new("RGB", (20, 32)).save(contents, "PNG")
            return SimpleUploadedFile(name, contents.getvalue(), content_type="image/png")

        field = Resource._meta.get_field("cover_image")
        url = f"/api/v1/admin/resources/{self.resource.pk}/"
        with tempfile.TemporaryDirectory() as directory, patch.object(
            field, "storage", FileSystemStorage(location=directory, base_url="/media/public/"),
        ):
            self.client.force_authenticate(self.student)
            self.assertEqual(self.client.patch(url, {"cover_image": cover("student.png")}).status_code, 403)
            self.client.force_authenticate(self.admin)
            saved = self.client.patch(url, {
                "cover_image": cover("original.png"), "summary": "A guide to inventory.", "courses": [self.course.pk],
            })
            self.assertEqual(saved.status_code, 200, saved.data)
            self.assertEqual(saved.data["courses"], [self.course.pk])
            self.assertTrue(saved.data["is_published"])
            invalid = self.client.patch(url, {"cover_image": SimpleUploadedFile("cover.png", b"not an image")})
            self.assertEqual(invalid.status_code, 400)
            changed = self.client.patch(url, {"cover_image": cover("replacement.png"), "courses": ""})
            self.assertEqual(changed.status_code, 200, changed.data)
            self.assertEqual(changed.data["courses"], [])
            self.assertNotEqual(changed.data["cover_url"], saved.data["cover_url"])
            self.assertTrue(Path(directory, "website/resources/replacement.png").is_file())
            self.client.force_authenticate(None)
            detail = self.client.get(f"{self.path}/").data
            self.assertEqual(detail["cover_url"], "http://testserver/media/public/website/resources/replacement.png")
            self.assertEqual(detail["summary"], "A guide to inventory.")
            self.assertEqual(detail["description"], self.resource.description)

    def test_entitlement_is_course_scoped_and_respects_suspension(self):
        self.assertEqual(self.client.get(f"{self.path}/included-detail/").status_code, 401)
        self.client.force_authenticate(self.outsider)
        self.assertEqual(self.client.post(f"{self.path}/access/").status_code, 403)
        self.assertEqual(self.client.get(f"{self.path}/included-detail/").status_code, 403)
        self.assertEqual(self.client.get("/api/v1/resources/included/").data["count"], 0)
        self.client.force_authenticate(self.student)
        listing = self.client.get(f"/api/v1/resources/included/?course={self.course.pk}")
        self.assertEqual(listing.data["count"], 1)
        self.assertTrue(listing.data["results"][0]["included"])
        detail = self.client.get(f"{self.path}/included-detail/").data
        self.assertTrue(detail["included"])
        self.assertNotIn("full_video", detail)
        self.assertNotIn("instructions", detail)
        self.assertEqual(self.client.post(f"{self.path}/access/").data["video"], self.resource.full_video)
        self.assertEqual(self.client.post(f"{self.path}/checkout/").status_code, 400)
        self.enrollment.status = Enrollment.Status.SUSPENDED
        self.enrollment.save()
        self.assertEqual(self.client.get(f"{self.path}/included-detail/").status_code, 403)
        self.assertEqual(self.client.post(f"{self.path}/access/").status_code, 403)

    def test_admin_can_prepare_and_publish_private_file(self):
        data = {"title": "Worksheet", "description": "Practice workbook", "kind": "file", "price": "2500", "courses": [self.course.pk]}
        self.client.force_authenticate(self.student)
        self.assertEqual(self.client.post("/api/v1/admin/resources/", data, format="json").status_code, 403)
        self.client.force_authenticate(self.admin)
        draft = self.client.post("/api/v1/admin/resources/", data, format="json")
        self.assertEqual(draft.status_code, 201, draft.data)
        path = f"/api/v1/admin/resources/{draft.data['id']}/"
        self.assertEqual(self.client.patch(path, {"is_published": True}, format="json").status_code, 400)
        with patch("apps.resources.api.storage._client") as storage:
            upload = self.client.post(path + "upload/", {"file": SimpleUploadedFile("notes.pdf", b"example")})
        self.assertEqual(upload.status_code, 200, upload.data)
        self.assertEqual(storage.return_value.upload_fileobj.call_args.kwargs["ExtraArgs"]["ContentType"], "application/octet-stream")
        self.assertEqual(self.client.patch(path, {"is_published": True}, format="json").status_code, 200)
        self.client.force_authenticate(self.student)
        with patch("apps.resources.api.storage.presigned_download_url", return_value="https://storage.example/signed") as sign:
            response = self.client.post(f"/api/v1/resources/{draft.data['id']}/access/")
        self.assertEqual(response.data["file_name"], "notes.pdf")
        self.assertTrue(sign.call_args.args[0].startswith("private/resources/"))

    def test_admin_cannot_publish_preview_using_the_full_video(self):
        self.client.force_authenticate(self.admin)
        response = self.client.patch(f"/api/v1/admin/resources/{self.resource.pk}/",
                                     {"preview_video": f"https://youtu.be/{self.resource.full_video}"}, format="json")
        self.assertEqual(response.status_code, 400)

    @patch("apps.resources.services.get_gateway")
    def test_initialization_retry_keeps_the_same_paystack_reference(self, gateway):
        data = {"email": "visitor@example.test", "access_key": str(uuid.uuid4()), "expected_total": "5000.00"}
        initialize = gateway.return_value.initialize
        initialize.side_effect = [PaymentProviderUnavailable(), {"authorization_url": "https://checkout.paystack.com/test"}]
        self.assertEqual(self.client.post(f"{self.path}/checkout/", data, format="json").status_code, 503)
        order = ResourceOrder.objects.get(access_key=data["access_key"])
        self.assertEqual(self.client.post(f"{self.path}/checkout/", data, format="json").data["reference"], order.reference)
        self.assertEqual([call.kwargs["reference"] for call in initialize.call_args_list], [order.reference] * 2)

    @patch("apps.resources.services.get_gateway")
    def test_guest_checkout_webhook_and_callback_share_one_verified_order(self, gateway):
        gateway.return_value.initialize.return_value = {"authorization_url": "https://checkout.paystack.com/test"}
        access_key = str(uuid.uuid4())
        data = {"email": "visitor@example.test", "access_key": access_key, "expected_total": "5000.00", "amount": 1}
        wrong_quote = self.client.post(f"{self.path}/checkout/", {**data, "expected_total": "1.00"}, format="json")
        self.assertEqual(wrong_quote.status_code, 400)
        gateway.assert_not_called()
        response = self.client.post(f"{self.path}/checkout/", data, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        order = ResourceOrder.objects.get(reference=response.data["reference"])
        self.assertEqual(order.amount, Decimal("5000.00"))
        self.assertTrue(gateway.return_value.initialize.call_args.kwargs["callback_url"].endswith("/resources/receipt/"))
        gateway.return_value.verify.return_value = {"status": "ongoing"}
        self.client.post(f"{self.path}/checkout/", data, format="json")
        self.assertEqual(gateway.return_value.initialize.call_count, 1)
        check = {"reference": order.reference, "access_key": access_key}
        endpoint = "/api/v1/resource-orders/verify/"
        self.assertEqual(self.client.post(endpoint, {**check, "access_key": str(uuid.uuid4())}, format="json").status_code, 404)
        gateway.return_value.verify.return_value = {"status": "ongoing"}
        self.assertEqual(self.client.post(endpoint, check, format="json").data, {"status": "pending"})
        gateway.return_value.verify.return_value = {"status": "success", "reference": order.reference, "amount": 499999, "currency": "NGN"}
        self.assertEqual(self.client.post(endpoint, check, format="json").status_code, 402)
        order.refresh_from_db()
        self.assertIsNone(order.paid_at)
        gateway.return_value.verify.return_value.update(amount=507500, requested_amount=500000, fees=7500)
        raw = json.dumps({"event": "charge.success", "data": {"reference": order.reference, "amount": 1}}).encode()
        signature = hmac.new(settings.PAYSTACK_SECRET_KEY.encode(), raw, hashlib.sha512).hexdigest()
        webhook = self.client.post("/api/v1/payments/webhook/", raw, content_type="application/json", HTTP_X_PAYSTACK_SIGNATURE=signature)
        self.assertEqual(webhook.status_code, 200)
        self.assertEqual(self.client.post(endpoint, check, format="json").data["video"], self.resource.full_video)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn(f"#access={access_key}", mail.outbox[0].body)
        self.assertFalse(Enrollment.objects.filter(student__email=data["email"]).exists())
