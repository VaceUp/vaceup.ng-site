import uuid

from django.conf import settings
from django.db import models
from django.core.validators import FileExtensionValidator
from django.utils import timezone

from apps.core.models import TimeStampedModel
from config.storages import public_media_storage


class Resource(TimeStampedModel):
    class Kind(models.TextChoices):
        FILE = "file", "Download"
        VIDEO = "video", "Video course"

    class Access(models.TextChoices):
        PUBLIC = "public", "Free public"
        STUDENT = "student", "Student exclusive"
        PAID = "paid", "Paid"

    class Category(models.TextChoices):
        DATA = "data-analytics", "Data Analytics and Business Intelligence"
        WEB = "web-development", "Web and Application Development"
        CYBER = "cybersecurity", "Cybersecurity"
        PRODUCT = "product-design", "UI/UX and Product Design"
        GRAPHIC = "graphic-design", "Graphic Design"
        AI = "ai-automation", "AI and Workflow Automation"
        CAREER = "career-development", "Remote Work and Career Development"
        INTERVIEW = "interview-templates", "Interview Preparation and Templates"
        OTHER = "other", "Other Professional Development Resources"

    access_type = models.CharField(max_length=10, choices=Access.choices, default=Access.PAID)
    category = models.CharField(max_length=24, choices=Category.choices, default=Category.OTHER, db_index=True)
    keywords = models.CharField(max_length=300, blank=True)
    title = models.CharField(max_length=200)
    summary = models.CharField(max_length=240, blank=True)
    description = models.TextField()
    cover_image = models.ImageField(
        upload_to="website/resources/", blank=True, storage=public_media_storage,
        validators=[FileExtensionValidator(["jpg", "jpeg", "png", "webp"])],
    )
    instructions = models.TextField(blank=True)
    kind = models.CharField(max_length=10, choices=Kind.choices)
    price = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    courses = models.ManyToManyField("courses.Course", blank=True, related_name="library_resources")
    preview_video = models.CharField(max_length=11, blank=True)
    full_video = models.CharField(max_length=11, blank=True)
    file_key = models.CharField(max_length=300, blank=True, editable=False)
    file_name = models.CharField(max_length=180, blank=True, editable=False)
    is_published = models.BooleanField(default=False)

    class Meta:
        ordering = ("-created_at", "-pk")

    def __str__(self):
        return self.title


def resource_reference():
    return f"resource_{uuid.uuid4().hex}"


class ResourceOrder(TimeStampedModel):
    resource = models.ForeignKey(Resource, on_delete=models.PROTECT, related_name="orders")
    email = models.EmailField()
    reference = models.CharField(max_length=64, unique=True, default=resource_reference, editable=False)
    access_key = models.UUIDField(unique=True, editable=False)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3)
    authorization_url = models.URLField(max_length=500, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    emailed_at = models.DateTimeField(null=True, blank=True)

    def mark_paid(self):
        self.paid_at = timezone.now()
        self.save(update_fields=["paid_at", "updated_at"])


class ResourceDownload(models.Model):
    class Group(models.TextChoices):
        VISITOR = "visitor", "Public / visitor"
        STUDENT = "student", "Student"

    class Source(models.TextChoices):
        LIBRARY = "library", "Public Library"
        PORTAL = "portal", "Student portal"
        RECEIPT = "receipt", "Purchase receipt"

    resource = models.ForeignKey(Resource, on_delete=models.CASCADE, related_name="downloads")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    full_name = models.CharField(max_length=150, blank=True)
    email = models.EmailField(db_index=True)
    group = models.CharField(max_length=10, choices=Group.choices)
    source = models.CharField(max_length=10, choices=Source.choices)
    marketing_opt_in = models.BooleanField(default=False)
    started_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-started_at", "-pk")
        indexes = [models.Index(fields=("resource", "group"))]
