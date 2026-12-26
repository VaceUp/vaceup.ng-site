from rest_framework.routers import DefaultRouter

from apps.resources.api import AdminDownloadViewSet, AdminResourceViewSet, CatalogViewSet, ResourceOrderViewSet

router = DefaultRouter()
router.register("resources", CatalogViewSet, basename="resource")
router.register("resource-orders", ResourceOrderViewSet, basename="resource-order")
router.register("admin/resources", AdminResourceViewSet, basename="admin-resource")
router.register("admin/resource-downloads", AdminDownloadViewSet, basename="admin-resource-download")
urlpatterns = router.urls
