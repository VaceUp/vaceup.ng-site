import re
import uuid
from pathlib import PurePath
from urllib.parse import parse_qs, urlsplit

from botocore.exceptions import BotoCoreError, ClientError
from django.conf import settings
from django.shortcuts import get_object_or_404
from django.utils.cache import add_never_cache_headers
from django.utils.http import content_disposition_header
from django.utils.text import Truncator
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from apps.core import storage
from apps.core.permissions import IsAdmin
from apps.core.throttling import DatabaseScopedRateThrottle
from apps.courses.models import Course
from apps.resources.models import Resource, ResourceOrder
from apps.resources.services import eligible_course_ids, included_for, initialize_resource_order, verify_resource_order


def youtube_id(value):
    if not value:
        return ""
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", value):
        return value
    try:
        url = urlsplit(value)
    except ValueError:
        raise serializers.ValidationError("Enter a valid YouTube link.") from None
    if url.scheme == "https":
        if url.netloc in ("youtube.com", "www.youtube.com", "m.youtube.com") and url.path == "/watch":
            value = parse_qs(url.query).get("v", [""])[0]
        elif url.netloc == "youtu.be":
            value = url.path.strip("/")
    if not re.fullmatch(r"[A-Za-z0-9_-]{11}", value):
        raise serializers.ValidationError("Enter a YouTube watch or youtu.be link.")
    return value


class CatalogSerializer(serializers.ModelSerializer):
    summary = serializers.SerializerMethodField()
    cover_url = serializers.ImageField(source="cover_image", read_only=True)
    currency = serializers.SerializerMethodField()
    course_titles = serializers.SlugRelatedField(source="courses", read_only=True, many=True, slug_field="title")
    included = serializers.SerializerMethodField()

    class Meta:
        model = Resource
        fields = ("id", "title", "summary", "description", "cover_url", "kind", "price", "currency",
                  "course_titles", "preview_video", "included")

    def get_summary(self, obj):
        return obj.summary or Truncator(" ".join(obj.description.split())).chars(180)

    def get_currency(self, obj):
        return settings.PAYMENT_CURRENCY.upper()

    def get_included(self, obj):
        return self.context["view"].action in {"included", "included_detail"}


class AdminSerializer(serializers.ModelSerializer):
    cover_url = serializers.ImageField(source="cover_image", read_only=True)
    preview_video = serializers.CharField(required=False, allow_blank=True, max_length=500)
    full_video = serializers.CharField(required=False, allow_blank=True, max_length=500)
    price = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=1)

    class Meta:
        model = Resource
        fields = ("id", "title", "summary", "description", "cover_image", "cover_url", "instructions", "kind", "price", "courses",
                  "preview_video", "full_video", "file_name", "is_published")
        read_only_fields = ("file_name",)
        extra_kwargs = {"description": {"max_length": 10000}, "instructions": {"max_length": 10000},
                        "cover_image": {"write_only": True}}

    validate_preview_video = staticmethod(youtube_id)
    validate_full_video = staticmethod(youtube_id)

    def to_internal_value(self, data):
        # In multipart, a single empty value represents clearing all course links.
        if hasattr(data, "getlist") and data.getlist("courses") == [""]:
            data = data.copy()
            data.setlist("courses", [])
        return super().to_internal_value(data)

    def validate_cover_image(self, image):
        if image.size > 5 * 1024 * 1024 or image.image.format not in {"JPEG", "PNG", "WEBP"}:
            raise serializers.ValidationError("Choose a JPG, PNG or WebP image up to 5 MB.")
        return image

    def validate(self, attrs):
        def current(field, default=""):
            return attrs.get(field, getattr(self.instance, field, default))
        full, preview = current("full_video"), current("preview_video")
        if full and full == preview:
            raise serializers.ValidationError({"preview_video": "Use a separate preview clip so the full video stays gated."})
        published = current("is_published", False)
        if published and current("kind") == Resource.Kind.VIDEO and not full:
            raise serializers.ValidationError({"full_video": "Add the full YouTube video before publishing."})
        if published and current("kind") == Resource.Kind.FILE and not current("file_name"):
            raise serializers.ValidationError({"file_name": "Save a draft and upload the file before publishing."})
        return attrs


class CheckoutSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    access_key = serializers.UUIDField()
    expected_total = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=1)


class OrderProofSerializer(serializers.Serializer):
    reference = serializers.RegexField(r"\Aresource_[0-9a-f]{32}\Z")
    access_key = serializers.UUIDField()


class PrivateResponse:
    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        add_never_cache_headers(response)
        return response


def delivery(resource):
    result = {"title": resource.title, "instructions": resource.instructions}
    if resource.kind == Resource.Kind.VIDEO:
        return {**result, "video": resource.full_video}
    if not resource.file_key:
        raise NotFound("The resource file is not available. Contact the academy.")
    try:
        url = storage.presigned_download_url(resource.file_key, expires=600)
    except (BotoCoreError, ClientError, ValueError):
        raise storage.StorageNotConfigured("This download is temporarily unavailable.") from None
    return {**result, "download_url": url, "file_name": resource.file_name}


class CatalogViewSet(PrivateResponse, viewsets.ReadOnlyModelViewSet):
    queryset = Resource.objects.filter(is_published=True).prefetch_related("courses")
    serializer_class = CatalogSerializer
    permission_classes = [AllowAny]
    lookup_value_regex = "[0-9]+"
    throttle_scope = None

    @action(detail=False, permission_classes=[IsAuthenticated])
    def included(self, request):
        course = request.query_params.get("course")
        if course:
            if not course.isascii() or not course.isdecimal() or len(course) > 10:
                raise serializers.ValidationError({"course": "Select a valid course."})
        courses = Course.objects.filter(pk=course) if course else None
        matching = self.get_queryset().filter(courses__in=eligible_course_ids(request.user, courses)).distinct()
        page = self.paginate_queryset(matching)
        return self.get_paginated_response(self.get_serializer(page, many=True).data)

    @action(detail=True, url_path="included-detail", permission_classes=[IsAuthenticated])
    def included_detail(self, request, pk=None):
        resource = self.get_object()
        if not included_for(request.user, resource):
            raise PermissionDenied("This resource is included only for eligible students in a linked course.")
        return Response(self.get_serializer(resource).data)

    @action(detail=True, methods=["post"], permission_classes=[IsAuthenticated])
    def access(self, request, pk=None):
        resource = self.get_object()
        if not included_for(request.user, resource):
            raise PermissionDenied("This resource is included only for eligible students in a linked course.")
        return Response(delivery(resource))

    @action(detail=True, methods=["post"], throttle_classes=[DatabaseScopedRateThrottle],
            throttle_scope="resource_checkout")
    def checkout(self, request, pk=None):
        resource = self.get_object()
        if included_for(request.user, resource):
            raise serializers.ValidationError("This resource is included in your course. Open it from My resources.")
        data = CheckoutSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        order = initialize_resource_order(resource=resource,
                                          email=data.validated_data["email"].casefold(),
                                          access_key=data.validated_data["access_key"],
                                          expected_total=data.validated_data["expected_total"])
        return Response({"reference": order.reference, "authorization_url": order.authorization_url,
                         "paid": bool(order.paid_at)})


class ResourceOrderViewSet(PrivateResponse, viewsets.GenericViewSet):
    permission_classes = [AllowAny]
    serializer_class = OrderProofSerializer
    throttle_classes = [DatabaseScopedRateThrottle]
    throttle_scope = "resource_checkout"

    @action(detail=False, methods=["post"])
    def verify(self, request):
        data = self.get_serializer(data=request.data)
        data.is_valid(raise_exception=True)
        order = verify_resource_order(get_object_or_404(ResourceOrder, **data.validated_data))
        if not order.paid_at:
            return Response({"status": "pending"})
        return Response({"status": "success", **delivery(order.resource)})


class AdminResourceViewSet(PrivateResponse, mixins.CreateModelMixin, mixins.UpdateModelMixin,
                           viewsets.ReadOnlyModelViewSet):
    queryset = Resource.objects.prefetch_related("courses")
    serializer_class = AdminSerializer
    permission_classes = [IsAdmin]
    lookup_value_regex = "[0-9]+"

    @action(detail=True, methods=["post"])
    def upload(self, request, pk=None):
        resource = self.get_object()
        upload = request.FILES.get("file")
        if not upload or not 0 < upload.size <= 25 * 1024 * 1024:
            raise serializers.ValidationError({"file": "Choose a non-empty file up to 25 MB."})
        name = PurePath(upload.name).name
        extension = PurePath(name).suffix.lower()
        if extension not in {".pdf", ".zip", ".xlsx", ".csv", ".docx", ".pptx", ".txt"} or len(name) > 180:
            raise serializers.ValidationError({"file": "Choose a PDF, ZIP, spreadsheet, document, slide deck or text file."})
        key = f"private/resources/{uuid.uuid4().hex}{extension}"
        try:
            storage._client().upload_fileobj(upload, settings.AWS_STORAGE_BUCKET_NAME, key, ExtraArgs={
                "ContentType": "application/octet-stream",
                "ContentDisposition": content_disposition_header(True, name),
            })
        except (BotoCoreError, ClientError, ValueError):
            raise storage.StorageNotConfigured("The private resource file could not be saved. Try again.") from None
        resource.file_key, resource.file_name = key, name
        resource.save(update_fields=["file_key", "file_name", "updated_at"])
        return Response({"file_name": name})
