import csv
import logging
import re
import uuid
from pathlib import PurePath
from urllib.parse import parse_qs, urlsplit

from botocore.exceptions import BotoCoreError, ClientError
from django.conf import settings
from django.core.mail import send_mail
from django.db.models import Count, Exists, OuterRef, Q
from django.http import HttpResponse, StreamingHttpResponse
from django.shortcuts import get_object_or_404
from django.utils.cache import add_never_cache_headers
from django.utils.http import content_disposition_header
from django.utils.text import Truncator
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from apps.accounts.mail_delivery import classify_delivery_failure
from apps.core import storage
from apps.core.permissions import IsAdmin
from apps.core.throttling import DatabaseScopedRateThrottle
from apps.courses.models import Course
from apps.marketing.models import EmailSuppression, EmailUnsubscribe
from apps.resources.models import Resource, ResourceDownload, ResourceOrder
from apps.resources.services import eligible_course_ids, included_for, initialize_resource_order, verify_resource_order


logger = logging.getLogger(__name__)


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
    download_count = serializers.IntegerField(read_only=True)
    file_name = serializers.CharField(read_only=True)
    category_label = serializers.CharField(source="get_category_display", read_only=True)
    preview_video = serializers.SerializerMethodField()

    class Meta:
        model = Resource
        fields = ("id", "title", "summary", "description", "cover_url", "kind", "price", "currency",
                  "course_titles", "preview_video", "included", "file_name", "category", "category_label",
                  "access_type", "download_count")

    def get_summary(self, obj):
        return obj.summary or Truncator(" ".join(obj.description.split())).chars(180)

    def get_currency(self, obj):
        return settings.PAYMENT_CURRENCY.upper()

    def get_included(self, obj):
        return any(course.pk in self.context["eligible_courses"] for course in obj.courses.all())

    def get_preview_video(self, obj):
        if obj.access_type == Resource.Access.STUDENT and not self.get_included(obj):
            return ""
        return obj.preview_video


class AdminSerializer(serializers.ModelSerializer):
    cover_url = serializers.ImageField(source="cover_image", read_only=True)
    preview_video = serializers.CharField(required=False, allow_blank=True, max_length=500)
    full_video = serializers.CharField(required=False, allow_blank=True, max_length=500)
    price = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0, required=False, allow_null=True)
    download_count = serializers.IntegerField(read_only=True, default=0)
    visitor_downloads = serializers.IntegerField(read_only=True, default=0)
    student_downloads = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Resource
        fields = ("id", "title", "summary", "description", "cover_image", "cover_url", "instructions", "kind", "price", "courses",
                  "preview_video", "full_video", "file_name", "is_published", "access_type", "category", "keywords",
                  "download_count", "visitor_downloads", "student_downloads")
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
        access = current("access_type", Resource.Access.PAID)
        price = current("price", 0)
        if access == Resource.Access.PAID and not price:
            raise serializers.ValidationError({"price": "Enter a positive price for a paid resource."})
        if access != Resource.Access.PAID:
            if attrs.get("price"):
                raise serializers.ValidationError({"price": "Free resources must have a blank or zero price."})
            attrs["price"] = 0
        if access == Resource.Access.STUDENT and self.instance and self.instance.orders.exists():
            raise serializers.ValidationError({"access_type": "This resource has purchase history. Create a separate student-exclusive resource."})
        if full and full == preview:
            raise serializers.ValidationError({"preview_video": "Use a separate preview clip so the full video stays gated."})
        published = current("is_published", False)
        if published and access == Resource.Access.STUDENT:
            linked_courses = attrs.get("courses")
            if linked_courses is None:
                linked_courses = self.instance and self.instance.courses.exists()
            if not linked_courses:
                raise serializers.ValidationError({"courses": "Link at least one course before publishing a student-exclusive resource."})
            if current("kind") == Resource.Kind.VIDEO:
                raise serializers.ValidationError({"kind": "Student-exclusive resources require a private file. Unlisted video links can be shared."})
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


class DownloadRequest(serializers.Serializer):
    full_name = serializers.CharField(max_length=150, required=False)
    email = serializers.EmailField(max_length=254, required=False)
    marketing_opt_in = serializers.BooleanField(default=False)
    source = serializers.ChoiceField(choices=("library", "portal"), default="library")


def delivery(resource):
    result = {"title": resource.title, "instructions": resource.instructions}
    if resource.kind == Resource.Kind.VIDEO:
        return {**result, "video": resource.full_video}
    if not resource.file_key:
        raise NotFound("The resource file is not available. Contact the academy.")
    return {**result, "file_name": resource.file_name}


class DownloadBody:
    chunk_size = 64 * 1024

    def __init__(self, body):
        self.body = body
        self.first = body.read(self.chunk_size)

    def __iter__(self):
        yield self.first
        yield from iter(lambda: self.body.read(self.chunk_size), b"")

    def close(self):
        self.body.close()


def open_download(resource, request, *, email, full_name="", opt_in=False, source, confirm=False):
    if resource.kind != Resource.Kind.FILE or not resource.file_key:
        raise NotFound("The resource file is not available.")
    try:
        obj = storage._client().get_object(Bucket=settings.AWS_STORAGE_BUCKET_NAME, Key=resource.file_key)
    except (BotoCoreError, ClientError, ValueError):
        raise storage.StorageNotConfigured("This download is temporarily unavailable.") from None

    body = obj["Body"]
    try:
        stream = DownloadBody(body)
        if not stream.first:
            raise ValueError("Empty resource")
    except (BotoCoreError, ClientError, OSError, ValueError):
        body.close()
        raise storage.StorageNotConfigured("This download is temporarily unavailable.") from None

    user = request.user if request.user.is_authenticated else None
    try:
        ResourceDownload.objects.create(
            resource=resource, user=user, email=email, full_name=full_name[:150], marketing_opt_in=opt_in,
            group=ResourceDownload.Group.STUDENT if user and user.is_student else ResourceDownload.Group.VISITOR,
            source=source,
        )
    except Exception:
        body.close()
        raise
    if confirm:
        try:
            send_mail("Your VaceUp Library download",
                      f"You requested {resource.title} from the VaceUp Library.\n\n"
                      f"Visit the Library: {settings.FRONTEND_BASE_URL.rstrip('/')}/resources/detail/?id={resource.pk}",
                      None, [email])
        except Exception as exc:
            failure = classify_delivery_failure(exc)
            logger.warning("Library download confirmation failed for resource %s: %s", resource.pk, failure.code)
    response = StreamingHttpResponse(stream, content_type="application/octet-stream")
    response["Content-Disposition"] = content_disposition_header(True, resource.file_name)
    if "ContentLength" in obj:
        response["Content-Length"] = obj["ContentLength"]
    return response


class CatalogViewSet(PrivateResponse, viewsets.ReadOnlyModelViewSet):
    queryset = (Resource.objects.filter(is_published=True).prefetch_related("courses")
                .annotate(download_count=Count("downloads", distinct=True)).order_by("-created_at", "-pk"))
    serializer_class = CatalogSerializer
    permission_classes = [AllowAny]
    lookup_value_regex = "[0-9]+"
    throttle_scope = None

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if not hasattr(self, "eligible_courses"):
            self.eligible_courses = eligible_course_ids(self.request.user)
        context["eligible_courses"] = self.eligible_courses
        return context

    def list(self, request, *args, **kwargs):
        resources = self.get_queryset()
        category = request.query_params.get("category", "")
        if category:
            if category not in Resource.Category.values:
                raise serializers.ValidationError({"category": "Choose a Library category."})
            resources = resources.filter(category=category)
        for term in request.query_params.get("q", "")[:120].split()[:10]:
            resources = resources.filter(Q(title__icontains=term) | Q(keywords__icontains=term)
                                         | Q(summary__icontains=term) | Q(description__icontains=term))
        return self.get_paginated_response(self.get_serializer(self.paginate_queryset(resources), many=True).data)

    @action(detail=False, permission_classes=[IsAuthenticated])
    def included(self, request):
        course = request.query_params.get("course")
        if course:
            if not course.isascii() or not course.isdecimal() or len(course) > 10:
                raise serializers.ValidationError({"course": "Select a valid course."})
        courses = Course.objects.filter(pk=course) if course else None
        course_ids = eligible_course_ids(request.user, courses)
        linked = Resource.courses.through.objects.filter(resource_id=OuterRef("pk"), course_id__in=course_ids)
        matching = self.get_queryset().filter(Exists(linked))
        page = self.paginate_queryset(matching)
        return self.get_paginated_response(self.get_serializer(page, many=True).data)

    @action(detail=True, url_path="included-detail", permission_classes=[IsAuthenticated])
    def included_detail(self, request, pk=None):
        resource = self.get_object()
        if not included_for(request.user, resource):
            raise PermissionDenied("This resource is included only for eligible students in a linked course.")
        return Response(self.get_serializer(resource).data)

    @action(detail=True, methods=["post"])
    def access(self, request, pk=None):
        resource = self.get_object()
        if resource.access_type != Resource.Access.PUBLIC and not included_for(request.user, resource):
            raise PermissionDenied("This resource requires access through an active paid programme or a verified purchase.")
        return Response(delivery(resource))

    @action(detail=True, methods=["post"], throttle_classes=[DatabaseScopedRateThrottle], throttle_scope="resource_checkout")
    def download(self, request, pk=None):
        resource = self.get_object()
        if resource.access_type != Resource.Access.PUBLIC and not included_for(request.user, resource):
            raise PermissionDenied("This resource requires access through an active paid programme or a verified purchase.")
        form = DownloadRequest(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        user = request.user
        if user.is_authenticated:
            email, name = user.email, user.full_name
        else:
            if not data.get("full_name") or not data.get("email"):
                raise serializers.ValidationError("Enter your name and email, or sign in to download.")
            email, name = data["email"], data["full_name"]
        return open_download(resource, request, email=email.casefold(), full_name=name,
                             opt_in=data["marketing_opt_in"], source=data["source"] if user.is_authenticated else "library",
                             confirm=not user.is_authenticated)

    @action(detail=True, methods=["post"], throttle_classes=[DatabaseScopedRateThrottle],
            throttle_scope="resource_checkout")
    def checkout(self, request, pk=None):
        resource = self.get_object()
        if resource.access_type != Resource.Access.PAID:
            raise serializers.ValidationError("This resource is not sold through checkout.")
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


    @action(detail=False, methods=["post"])
    def download(self, request):
        proof = self.get_serializer(data=request.data)
        proof.is_valid(raise_exception=True)
        order = get_object_or_404(ResourceOrder.objects.select_related("resource"), paid_at__isnull=False, **proof.validated_data)
        user = request.user
        name = user.full_name if user.is_authenticated and user.email.casefold() == order.email.casefold() else ""
        return open_download(order.resource, request, email=order.email, full_name=name, source=ResourceDownload.Source.RECEIPT)


class DownloadLogSerializer(serializers.ModelSerializer):
    resource_title = serializers.CharField(source="resource.title")

    class Meta:
        model = ResourceDownload
        fields = ("id", "resource", "resource_title", "full_name", "email", "group", "source", "started_at", "marketing_opt_in")


def safe_csv(value):
    value = str(value)
    return "'" + value if value.lstrip().startswith(("=", "+", "-", "@")) or value.startswith(("\t", "\r", "\n")) else value


class AdminDownloadViewSet(PrivateResponse, viewsets.ReadOnlyModelViewSet):
    permission_classes = [IsAdmin]
    serializer_class = DownloadLogSerializer
    http_method_names = ["get", "head", "options"]

    def get_queryset(self):
        rows = ResourceDownload.objects.select_related("resource")
        if self.request.query_params.get("opted_in") == "true":
            suppressed = EmailSuppression.objects.filter(email__iexact=OuterRef("email"))
            unsubscribed = EmailUnsubscribe.objects.filter(user__email__iexact=OuterRef("email")).filter(
                Q(unsubscribe_all=True) | Q(marketing_emails=False)
            )
            rows = rows.filter(marketing_opt_in=True).filter(~Exists(suppressed), ~Exists(unsubscribed))
        return rows

    @action(detail=False)
    def export(self, request):
        response = HttpResponse(content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = 'attachment; filename="library-downloads.csv"'
        writer = csv.writer(response)
        writer.writerow(["Name", "Email", "Resource", "Initiated at", "Group", "Source", "Marketing opt-in"])
        for row in self.get_queryset().iterator(chunk_size=1000):
            writer.writerow(map(safe_csv, [row.full_name, row.email, row.resource.title, row.started_at.isoformat(),
                                           row.get_group_display(), row.get_source_display(), "Yes" if row.marketing_opt_in else "No"]))
        return response


class AdminResourceViewSet(PrivateResponse, mixins.CreateModelMixin, mixins.UpdateModelMixin,
                           viewsets.ReadOnlyModelViewSet):
    queryset = Resource.objects.prefetch_related("courses").annotate(
        download_count=Count("downloads", distinct=True),
        visitor_downloads=Count("downloads", distinct=True, filter=Q(downloads__group="visitor")),
        student_downloads=Count("downloads", distinct=True, filter=Q(downloads__group="student")),
    ).order_by("-created_at", "-pk")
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
