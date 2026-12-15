"""Tests for scheduling, join-window gating, attendance, and LiveKit tokens."""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.courses.models import Category, Course
from apps.enrollment.models import Enrollment
from apps.liveclasses.livekit import (
    livekit_configured, livekit_ws_url, missing_settings_advice,
)
from apps.liveclasses.models import Attendance, LiveClass

User = get_user_model()

LC = "/api/v1/live-classes/"


@override_settings(SECURE_SSL_REDIRECT=False)
class LiveClassTests(APITestCase):
    def setUp(self):
        from django.core.cache import cache
        cache.clear()
        self.instr = User.objects.create_user(
            email="i@vaceup.ng", password="x", full_name="Ins",
            role=User.Role.INSTRUCTOR, is_active=True)
        self.instr2 = User.objects.create_user(
            email="i2@vaceup.ng", password="x", full_name="Ins2",
            role=User.Role.INSTRUCTOR, is_active=True)
        self.student = User.objects.create_user(
            email="s@vaceup.ng", password="x", full_name="Stud",
            role=User.Role.STUDENT, is_active=True)
        self.outsider = User.objects.create_user(
            email="o@vaceup.ng", password="x", full_name="Out",
            role=User.Role.STUDENT, is_active=True)
        self.cat = Category.objects.create(name="Cat")
        self.course = Course.objects.create(
            title="C", category=self.cat, instructor=self.instr,
            price=0, is_published=True)
        Enrollment.objects.create(student=self.student, course=self.course,
                                  status=Enrollment.Status.ACTIVE)

    def _class(self, *, start=None, provider="external", **kw):
        return LiveClass.objects.create(
            course=self.course, title="Lecture",
            scheduled_start=start or timezone.now(),
            duration_minutes=60, provider=provider,
            join_url="https://meet.example/abc", **kw)

    # --- scheduling ---------------------------------------------------------
    def test_learner_links_hidden_until_join_and_access_is_json_serializable(self):
        lc = self._class(start=timezone.now() + timedelta(days=1))
        self.client.force_authenticate(self.student)
        result = self.client.get(f"{LC}{lc.pk}/")
        self.assertNotIn("join_url", result.data)
        access = self.client.get(f"{LC}{lc.pk}/access/")
        self.assertEqual(access.status_code, 200, access.data)
        self.assertIsInstance(access.data["enrollment"], int)
        self.assertNotIn("join_url", access.data["live_class"])
        self.assertIn(b'can_join_live', access.content)
        self.client.force_authenticate(self.instr)
        self.assertEqual(self.client.get(f"{LC}{lc.pk}/").data["join_url"], lc.join_url)

    def test_external_meeting_validation_and_student_cannot_host(self):
        lc = self._class()
        self.client.force_authenticate(self.instr)
        for url in ["http://meet.example/x", "https://name:secret@meet.example/x"]:
            self.assertEqual(self.client.patch(f"{LC}{lc.pk}/", {"join_url": url}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(f"{LC}{lc.pk}/", {"duration_minutes": 0}, format="json").status_code, 400)
        self.client.force_authenticate(self.student)
        self.assertEqual(self.client.patch(f"{LC}{lc.pk}/", {"status": "live"}, format="json").status_code, 403)

    def test_cancelled_session_cannot_be_joined_by_student(self):
        lc = self._class()
        self.client.force_authenticate(self.instr)
        self.assertEqual(self.client.patch(f"{LC}{lc.pk}/", {"status": "cancelled"}, format="json").status_code, 200)
        self.client.force_authenticate(self.student)
        self.assertEqual(self.client.post(f"{LC}{lc.pk}/join/").status_code, 409)

    def test_class_timeline_uses_the_join_window_even_without_manual_status_changes(self):
        now = timezone.now()
        upcoming = self._class(start=now + timedelta(hours=2))
        live = self._class(start=now - timedelta(minutes=10))
        past = self._class(start=now - timedelta(hours=2))
        cancelled = self._class(start=now - timedelta(hours=3), status=LiveClass.Status.CANCELLED)
        self.client.force_authenticate(self.student)
        for phase, item in (("scheduled", upcoming), ("live", live), ("ended", past), ("cancelled", cancelled)):
            response = self.client.get(LC, {"course": self.course.pk, "phase": phase})
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual([(row["id"], row["phase"]) for row in response.data["results"]], [(item.pk, phase)])
        self.assertFalse(self.client.get(f"{LC}{upcoming.pk}/").data["joinable"])
        self.assertTrue(self.client.get(f"{LC}{live.pk}/access/").data["can_join_live"])

    def test_session_with_attendance_cannot_move_course(self):
        lc = self._class()
        Attendance.objects.create(live_class=lc, student=self.student)
        other = Course.objects.create(title="Other taught course", category=self.cat, instructor=self.instr)
        self.client.force_authenticate(self.instr)
        self.assertEqual(self.client.patch(f"{LC}{lc.pk}/", {"course": other.pk}, format="json").status_code, 400)

    def test_instructor_schedules_on_own_course(self):
        self.client.force_authenticate(self.instr)
        r = self.client.post(LC, {
            "course": self.course.id, "title": "Intro",
            "scheduled_start": timezone.now().isoformat(),
            "duration_minutes": 45, "provider": "external",
            "join_url": "https://meet.example/x"}, format="json")
        self.assertEqual(r.status_code, 201)

    def test_instructor_cannot_schedule_on_foreign_course(self):
        self.client.force_authenticate(self.instr2)
        r = self.client.post(LC, {
            "course": self.course.id, "title": "Sneak",
            "scheduled_start": timezone.now().isoformat()}, format="json")
        self.assertEqual(r.status_code, 403)

    # --- listing scope ------------------------------------------------------
    def test_student_sees_only_enrolled_course_classes(self):
        self._class()
        self.client.force_authenticate(self.student)
        self.assertEqual(self.client.get(LC).data["count"], 1)
        self.client.force_authenticate(self.outsider)
        self.assertEqual(self.client.get(LC).data["count"], 0)

    # --- joining ------------------------------------------------------------
    def test_enrolled_student_joins_in_window_records_attendance(self):
        lc = self._class(start=timezone.now())
        self.client.force_authenticate(self.student)
        r = self.client.post(f"{LC}{lc.id}/join/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["provider"], "external")
        self.assertEqual(r.data["url"], "https://meet.example/abc")
        self.assertTrue(Attendance.objects.filter(
            live_class=lc, student=self.student).exists())

    def test_join_outside_window_rejected(self):
        lc = self._class(start=timezone.now() + timedelta(days=2))
        self.client.force_authenticate(self.student)
        r = self.client.post(f"{LC}{lc.id}/join/")
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.data["error"]["code"], "class_not_joinable")

    def test_non_enrolled_cannot_join(self):
        lc = self._class(start=timezone.now())
        self.client.force_authenticate(self.outsider)
        r = self.client.post(f"{LC}{lc.id}/join/")
        self.assertEqual(r.status_code, 404)  # not in their queryset

    def test_host_can_join_anytime(self):
        lc = self._class(start=timezone.now() + timedelta(days=5))
        self.client.force_authenticate(self.instr)
        r = self.client.post(f"{LC}{lc.id}/join/")
        self.assertEqual(r.status_code, 200)

    # --- attendance ---------------------------------------------------------
    def test_instructor_reads_attendance(self):
        lc = self._class(start=timezone.now())
        self.client.force_authenticate(self.student)
        self.client.post(f"{LC}{lc.id}/join/")
        self.client.force_authenticate(self.instr)
        r = self.client.get(f"{LC}{lc.id}/attendance/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(r.data), 1)
        self.assertEqual(r.data[0]["student"]["email"], "s@vaceup.ng")

    # --- LiveKit token ------------------------------------------------------
    @override_settings(LIVEKIT_API_KEY="devkey", LIVEKIT_API_SECRET="devsecret",
                       LIVEKIT_WS_URL="wss://lk.example")
    def test_livekit_join_mints_token(self):
        import jwt
        lc = self._class(start=timezone.now(), provider="livekit",
                         room_name="room-1")
        self.client.force_authenticate(self.student)
        r = self.client.post(f"{LC}{lc.id}/join/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["provider"], "livekit")
        self.assertEqual(r.data["ws_url"], "wss://lk.example")
        claims = jwt.decode(r.data["token"], "devsecret", algorithms=["HS256"])
        self.assertEqual(claims["video"]["room"], "room-1")
        self.assertTrue(claims["video"]["roomJoin"])
        # A student is in the conversation: microphone, camera and the screen
        # share are theirs to use, and the seat says they are not hosting.
        self.assertTrue(claims["video"]["canPublish"])
        self.assertTrue(r.data["can_publish"])
        self.assertFalse(r.data["is_host"])
        self.assertEqual(r.data["identity"], str(self.student.id))
        self.assertTrue(r.data["display_name"])

    @override_settings(LIVEKIT_API_KEY="devkey", LIVEKIT_API_SECRET="devsecret",
                       LIVEKIT_WS_URL="wss://lk.example")
    def test_livekit_host_seat_is_named_as_the_host(self):
        lc = self._class(start=timezone.now() + timedelta(days=5), provider="livekit",
                         room_name="room-2")
        self.client.force_authenticate(self.instr)
        r = self.client.post(f"{LC}{lc.id}/join/")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.data["is_host"])
        self.assertTrue(r.data["can_publish"])


class LiveKitAddressTests(SimpleTestCase):
    """What the browser is handed to dial, and what counts as having nothing to dial."""

    def test_a_pasted_address_is_repaired_to_a_socket(self):
        # The LiveKit dashboard shows an https URL; the room client only speaks
        # ws:// and wss://, and a bare host is how people paste it.
        for pasted, expected in [
            ("https://proj.livekit.cloud", "wss://proj.livekit.cloud"),
            ("lk.example/", "wss://lk.example"),
            ("ws://localhost:7880", "ws://localhost:7880"),
        ]:
            with self.subTest(pasted=pasted):
                with override_settings(LIVEKIT_WS_URL=pasted):
                    self.assertEqual(livekit_ws_url(), expected)

    def test_an_address_the_browser_could_not_dial_is_reported_as_missing(self):
        for pasted in ["", "   ", "not a url", "ftp://lk.example"]:
            with self.subTest(pasted=pasted):
                with override_settings(LIVEKIT_WS_URL=pasted):
                    self.assertEqual(livekit_ws_url(), "")

    def test_no_value_takes_the_events_page_down_with_it(self):
        """The public Events list asks this question for every row it serialises.

        A urlsplit raises on an unbalanced bracket, and that raise arriving in a
        serializer is a 500 on the whole page — the worst version of a settings
        typo, because the screen calls it "service temporarily unavailable".
        """
        for pasted in ["wss://[oops:9", "wss://proj.livekit.cloud]", "wss://x:99999999",
                       "wss://x:abc", "[", "%", "wss://\u0000"]:
            with self.subTest(pasted=pasted):
                with override_settings(LIVEKIT_WS_URL=pasted):
                    try:
                        livekit_ws_url()
                    except Exception as exc:
                        self.fail(f"LIVEKIT_WS_URL={pasted!r} raised {exc!r} instead of reporting no address")

    def test_keys_alone_do_not_add_up_to_a_room(self):
        with override_settings(LIVEKIT_API_KEY="devkey", LIVEKIT_API_SECRET="secret",
                               LIVEKIT_WS_URL=""):
            advice = missing_settings_advice()
            self.assertFalse(livekit_configured())
            self.assertIn("LIVEKIT_WS_URL", advice)
            self.assertNotIn("LIVEKIT_API_KEY", advice)
