"""Live class endpoints: schedule (instructor), list/join (student), attendance."""
from django.db.models import DateTimeField, DurationField, Exists, ExpressionWrapper, F, OuterRef, Q, Value
from django.utils import timezone
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from django.http import HttpResponseRedirect

from apps.core.permissions import IsInstructorOrAdmin
from apps.enrollment.models import Enrollment
from apps.liveclasses import services
from apps.liveclasses.models import Attendance, JOIN_EARLY, JOIN_GRACE, LiveClass
from apps.liveclasses.serializers import (
    AttendanceSerializer,
    LiveClassSerializer,
)


class LiveClassViewSet(viewsets.ModelViewSet):
    serializer_class = LiveClassSerializer
    filterset_fields = ["course", "status"]
    ordering_fields = ["scheduled_start"]

    def get_queryset(self):
        qs = LiveClass.objects.select_related("course").all()
        if self.action == "list":
            phase = self.request.query_params.get("phase")
            if phase in LiveClass.Status.values:
                now = timezone.now()
                duration = ExpressionWrapper(F("duration_minutes") * Value(60_000_000), output_field=DurationField())
                qs = qs.annotate(end_at=ExpressionWrapper(F("scheduled_start") + duration, output_field=DateTimeField()))
                ended = Q(status=LiveClass.Status.ENDED) | Q(end_at__lt=now - JOIN_GRACE)
                if phase == LiveClass.Status.CANCELLED:
                    qs = qs.filter(status=LiveClass.Status.CANCELLED)
                elif phase == LiveClass.Status.ENDED:
                    qs = qs.exclude(status=LiveClass.Status.CANCELLED).filter(ended)
                else:
                    running = Q(scheduled_start__lte=now) | Q(status=LiveClass.Status.LIVE, scheduled_start__lte=now + JOIN_EARLY)
                    qs = qs.exclude(status=LiveClass.Status.CANCELLED).exclude(ended)
                    qs = qs.filter(running) if phase == LiveClass.Status.LIVE else qs.exclude(running)
        user = self.request.user
        if not user.is_authenticated:
            return qs.none()
        if user.is_admin:
            return qs
        if user.is_instructor:
            return qs.filter(course__instructor=user)
        # Students: classes on courses they're actively enrolled in.
        return qs.filter(
            course__enrollments__student=user,
            course__enrollments__status__in=(
                Enrollment.Status.ACTIVE, Enrollment.Status.COMPLETED,
            ),
        ).annotate(
            member_attended=Exists(Attendance.objects.filter(
                live_class=OuterRef("pk"), student=user)),
        ).distinct()

    def get_permissions(self):
        if self.action in (
            "create", "update", "partial_update", "destroy", "attendance",
        ):
            return [IsInstructorOrAdmin()]
        return [IsAuthenticated()]

    def _get_access_context(self, live_class, user):
        """Compute student access context for a live class."""
        now = timezone.now()
        class_start = live_class.scheduled_start
        # Check enrollment
        enrollment = Enrollment.objects.filter(
            student=user, course=live_class.course,
            status__in=(Enrollment.Status.ACTIVE, Enrollment.Status.COMPLETED)
        ).first()
        
        is_paid = enrollment is not None and services.course_access_is_current(user=user, course=live_class.course)
        phase = live_class.phase(now)
        
        return {
            "can_join_live": is_paid and live_class.is_joinable(now),
            "can_view_recording": is_paid and live_class.recording_status == "ready",
            "show_payment_prompt": not is_paid,
            "show_calendar_reminder": is_paid and phase == LiveClass.Status.SCHEDULED and now < class_start,
            "show_recorded_prompt": is_paid and phase == LiveClass.Status.ENDED and live_class.recording_status != "ready",
            "live_class": LiveClassSerializer(live_class, context={"request": self.request}).data,
            "enrollment": enrollment.pk if enrollment else None,
        }

    @action(detail=True, methods=["post"])
    def join(self, request, pk=None):
        """POST /live-classes/{id}/join/ → join credentials (records attendance)."""
        live_class = self.get_object()
        creds = services.join_live_class(user=request.user, live_class=live_class)
        return Response(creds)

    @action(detail=True, methods=["get"])
    def access(self, request, pk=None):
        """GET /live-classes/{id}/access/ → access context (join/recording/pay/calendar)."""
        live_class = self.get_object()
        context = self._get_access_context(live_class, request.user)
        return Response(context)

    from django.http import HttpResponseRedirect

    @action(detail=True, methods=["get"])
    def attendance(self, request, pk=None):
        """GET /live-classes/{id}/attendance/ → who joined (instructor/admin)."""
        live_class = self.get_object()  # ownership enforced by permission
        rows = (
            Attendance.objects.filter(live_class=live_class)
            .select_related("student")
            .order_by("joined_at")
        )
        return Response(AttendanceSerializer(rows, many=True).data)

    @action(detail=True, methods=["get"], url_path="recording")
    def recording(self, request, pk=None):
        """GET /live-classes/{id}/recording/ → signed playback URL."""
        live_class = self.get_object()
        
        # Check if recording is ready
        if live_class.recording_status != "ready" or not live_class.recording_key:
            return Response(
                {"detail": "Recording not available."},
                status=404
            )
        
        # Check access
        if not live_class._user_has_recording_access(request.user):
            return Response(
                {"detail": "You don't have access to this recording."},
                status=403
            )
        
        # Generate signed playback URL
        playback_url = live_class.get_recording_playback_url(request.user, expires_in=3600)
        
        if not playback_url:
            return Response(
                {"detail": "Could not generate playback URL."},
                status=500
            )
        
        # Redirect to the signed URL
        return HttpResponseRedirect(playback_url)

    @action(detail=True, methods=["get"], url_path="recording-url")
    def recording_url(self, request, pk=None):
        """GET /live-classes/{id}/recording-url/ → JSON signed playback URL."""
        live_class = self.get_object()
        if live_class.recording_status != "ready" or not live_class.recording_key:
            return Response({"detail": "Recording not available yet."}, status=404)
        if not live_class._user_has_recording_access(request.user):
            return Response(
                {"detail": "Recordings are available to learners enrolled in this course."},
                status=403,
            )
        playback_url = live_class.get_recording_playback_url(request.user, expires_in=3600)
        return Response({"url": playback_url, "expires_in": 3600})

    @action(detail=True, methods=["get"], url_path="my-attendance")
    def my_attendance(self, request, pk=None):
        """GET /live-classes/{id}/my-attendance/ → the caller's recorded join."""
        live_class = self.get_object()
        attendance = Attendance.objects.filter(
            live_class=live_class, student=request.user).first()
        return Response({
            "attended": attendance is not None,
            "joined_at": attendance.joined_at if attendance else None,
            "scheduled_start": live_class.scheduled_start,
            "scheduled_end": live_class.scheduled_end,
        })

    # --- Breakout Room Actions ---
    
    @action(detail=True, methods=["post"], url_path="breakouts/create")
    def create_breakouts(self, request, pk=None):
        """POST /live-classes/{id}/breakouts/create/ - create breakout rooms."""
        live_class = self.get_object()
        
        # Only instructor/host can create breakouts
        if not (request.user.is_admin or live_class.course.instructor_id == request.user.id):
            return Response({"detail": "Not authorized."}, status=403)
        
        count = request.data.get("count", 3)
        prefix = request.data.get("prefix", "breakout")
        
        rooms = live_class.create_breakout_rooms(count=count, prefix=prefix)
        
        return Response({
            "detail": f"Created {len(rooms)} breakout rooms.",
            "rooms": rooms,
        })

    @action(detail=True, methods=["get"], url_path="breakouts")
    def list_breakouts(self, request, pk=None):
        """GET /live-classes/{id}/breakouts/ - list breakout rooms."""
        live_class = self.get_object()
        rooms = live_class.get_breakout_rooms()
        return Response({"rooms": rooms})

    @action(detail=True, methods=["post"], url_path="breakouts/join")
    def join_breakout(self, request, pk=None):
        """POST /live-classes/{id}/breakouts/join/ - join a breakout room."""
        live_class = self.get_object()
        
        breakout_room = request.data.get("breakout_room")
        if not breakout_room:
            return Response({"detail": "breakout_room is required."}, status=400)
        
        # Verify breakout room exists
        rooms = live_class.get_breakout_rooms()
        room_names = [r["name"] for r in rooms]
        if breakout_room not in room_names:
            return Response({"detail": "Breakout room not found."}, status=404)
        
        # Check enrollment
        is_host = request.user.is_admin or live_class.course.instructor_id == request.user.id
        enrolled = Enrollment.objects.filter(
            student=request.user, course=live_class.course,
            status__in=(Enrollment.Status.ACTIVE, Enrollment.Status.COMPLETED),
        ).exists()
        
        if not (is_host or enrolled):
            return Response({"detail": "Not enrolled in this course."}, status=403)
        
        # Generate breakout room token
        from apps.liveclasses.livekit import (
            livekit_configured, livekit_ws_url, missing_settings_advice,
        )
        
        if not livekit_configured():
            return Response(
                {"detail": f"Breakout rooms are not switched on yet. {missing_settings_advice()}"},
                status=503,
            )
        
        main_room = live_class.room_name or f"class-{live_class.id}"
        breakout_room_name = breakout_room
        
        token = services.generate_breakout_token(
            identity=str(request.user.id),
            name=request.user.full_name,
            main_room=live_class.room_name or f"class-{live_class.id}",
            breakout_room=breakout_room,
        )
        
        if not token:
            return Response({"detail": "Failed to generate breakout token."}, status=500)
        
        return Response({
            "provider": "livekit",
            "room": breakout_room,
            "ws_url": livekit_ws_url(),
            "token": token,
            "identity": str(request.user.id),
            "display_name": request.user.full_name or ("Host" if is_host else "Guest"),
            "can_publish": True,
            "is_host": is_host,
            "breakout": True,
        })

    @action(detail=True, methods=["post"], url_path="breakouts/leave")
    def leave_breakout(self, request, pk=None):
        """POST /live-classes/{id}/breakouts/leave/ - leave breakout room, return to main."""
        live_class = self.get_object()
        
        creds = services.build_join_credentials(
            user=request.user,
            live_class=live_class,
            can_publish=True,
            is_host=request.user.is_admin or live_class.course.instructor_id == request.user.id,
        )
        
        return Response({
            "detail": "Returned to main room.",
            "credentials": creds,
        })

    @action(detail=True, methods=["post"], url_path="breakouts/close")
    def close_breakouts(self, request, pk=None):
        """POST /live-classes/{id}/breakouts/close/ - close all breakout rooms."""
        live_class = self.get_object()
        
        # Only instructor/host can close breakouts
        if not (request.user.is_admin or live_class.course.instructor_id == request.user.id):
            return Response({"detail": "Not authorized."}, status=403)
        
        live_class.close_breakout_rooms()
        
        return Response({"detail": "All breakout rooms closed."})
