from rest_framework.routers import DefaultRouter

from apps.resources.api import AdminResourceViewSet, CatalogViewSet, ResourceOrderViewSet

router = DefaultRouter()
router.register("resources", CatalogViewSet, basename="resource")
router.register("resource-orders", ResourceOrderViewSet, basename="resource-order")
router.register("admin/resources", AdminResourceViewSet, basename="admin-resource")
urlpatterns = router.urls
