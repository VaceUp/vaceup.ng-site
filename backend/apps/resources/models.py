import uuid

from django.db import models
from django.core.validators import FileExtensionValidator
from django.utils import timezone

from apps.core.models import TimeStampedModel
from config.storages import public_media_storage


class Resource(TimeStampedModel):
    class Kind(models.TextChoices):
        FILE = "file", "Download"
        VIDEO = "video", "Video course"

    title = models.CharField(max_length=200)
    summary = models.CharField(max_length=240, blank=True)
    description = models.TextField()
    cover_image = models.ImageField(
        upload_to="website/resources/", blank=True, storage=public_media_storage,
        validators=[FileExtensionValidator(["jpg", "jpeg", "png", "webp"])],
    )
    instructions = models.TextField(blank=True)
    kind = models.CharField(max_length=10, choices=Kind.choices)
    price = models.DecimalField(max_digits=10, decimal_places=2)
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
