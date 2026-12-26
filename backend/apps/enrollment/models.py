"""Enrollment links a Student to a Course and tracks completion."""
from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.utils import timezone
from django.utils.translation import gettext_lazy as _

from apps.core.models import TimeStampedModel

HUNDRED = Decimal("100.00")
CENTS = Decimal("0.01")


class Enrollment(TimeStampedModel):
    """A student's participation in one course, with a progress percentage."""

    class Status(models.TextChoices):
        ACTIVE = "active", _("Active")
        COMPLETED = "completed", _("Completed")
        SUSPENDED = "suspended", _("Suspended")

    student = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="enrollments",
        limit_choices_to={"role": "student"},
    )
    course = models.ForeignKey(
        "courses.Course",
        on_delete=models.CASCADE,
        related_name="enrollments",
    )
    intake = models.ForeignKey(
        "website.AcademyIntake", null=True, blank=True,
        on_delete=models.SET_NULL, related_name="enrollments",
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )
    progress_percent = models.DecimalField(
        max_digits=5, decimal_places=2, default=Decimal("0.00")
    )
    enrolled_at = models.DateTimeField(default=timezone.now)
    library_access_starts_on = models.DateField(null=True, blank=True)
    library_access_ends_on = models.DateField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    # Claim stamp for the weekly progress-reminder command; also throttles it.
    last_progress_reminder_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            # One enrollment per student per course.
            models.UniqueConstraint(fields=["student", "course", "intake"], name="uq_enrollment_student_course_intake")
        ]
        indexes = [
            models.Index(fields=["student", "status"]),
            models.Index(fields=["course", "status"]),
        ]

    def clean(self):
        super().clean()
        start, end = self.library_access_starts_on, self.library_access_ends_on
        if bool(start) != bool(end) or (start and end and end < start):
            raise ValidationError({"library_access_ends_on": "Enter both Library dates, with the end on or after the start."})

    def __str__(self):
        return f"{self.student} -> {self.course} ({self.progress_percent}%)"

    def recalculate_progress(self, *, save=True) -> Decimal:
        """Recompute completion % from LessonProgress rows.

        Progress is always *derived* from stored completions, never trusted
        from the client. Call this after marking a lesson complete.
        """
        total = self.course.total_lessons
        if total == 0:
            self.progress_percent = Decimal("0.00")
        else:
            done = self.lesson_progress.filter(completed=True).count()
            ratio = (Decimal(done) / Decimal(total)) * HUNDRED
            self.progress_percent = ratio.quantize(CENTS)

        # Auto-complete once the whole course is finished.
        finished = self.progress_percent >= HUNDRED
        newly_completed = finished and self.status == self.Status.ACTIVE
        if newly_completed:
            self.status = self.Status.COMPLETED
            self.completed_at = timezone.now()

        if save:
            self.save(
                update_fields=[
                    "progress_percent",
                    "status",
                    "completed_at",
                    "updated_at",
                ]
            )
        if save and newly_completed:
            # A milestone email must never break lesson completion; the sender
            # logs its own failures instead of raising.
            from .emails import send_completion_congratulations
            send_completion_congratulations(self)
        return self.progress_percent


class LessonProgress(TimeStampedModel):
    """Per-lesson completion flag underpinning enrollment progress."""

    enrollment = models.ForeignKey(
        "enrollment.Enrollment",
        on_delete=models.CASCADE,
        related_name="lesson_progress",
    )
    lesson = models.ForeignKey(
        "courses.Lesson",
        on_delete=models.CASCADE,
        related_name="progress_records",
    )
    completed = models.BooleanField(default=False)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["enrollment", "lesson"], name="uq_lessonprogress"
            )
        ]
        indexes = [models.Index(fields=["enrollment", "completed"])]

    def __str__(self):
        state = "done" if self.completed else "pending"
        return f"{self.enrollment_id}:{self.lesson_id} [{state}]"
