
from django.urls import path, include

from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenRefreshView

from .views import (
    SendOTP,
    VerifyOTP,
    UserProfileView,
    UserAddressView,
    AdminLogin,
    ProductViewSet,
    AdminCustomerListView,
    DeleteCustomerView,
    AdminDashboardStats,
    AdminCorporateEnquiryListView,
    AdminCorporateEnquiryDetailView,
    ContactSupportView,
    SessionVerificationView,
)

from .wishlist_views import (
    WishlistView,
    WishlistDetailView,
)

from .cart_views import (
    CartView,
    CartDetailView,
)


router = DefaultRouter()

router.register(
    r"products",
    ProductViewSet,
    basename="products"
)


urlpatterns = [

    # CUSTOMER AUTHENTICATION

    path(
        "send-otp/",
        SendOTP.as_view(),
        name="send-otp"
    ),

    path(
        "verify-otp/",
        VerifyOTP.as_view(),
        name="verify-otp"
    ),

    # ADMIN AUTHENTICATION

    path(
        "admin-login/",
        AdminLogin.as_view(),
        name="admin-login"
    ),

    # TOKEN REFRESH

    path(
        "token/refresh/",
        TokenRefreshView.as_view(),
        name="token-refresh"
    ),

    # SESSION VERIFICATION

    path(
        "session/",
        SessionVerificationView.as_view(),
        name="session-verification"
    ),

    # CUSTOMER PROFILE

    path(
        "profile/",
        UserProfileView.as_view(),
        name="user-profile"
    ),

    # CUSTOMER ADDRESS

    path(
        "addresses/",
        UserAddressView.as_view(),
        name="user-addresses"
    ),

    path(
        "addresses/<int:pk>/",
        UserAddressView.as_view(),
        name="user-address-detail"
    ),

    # CUSTOMER WISHLIST

    path(
        "wishlist/",
        WishlistView.as_view(),
        name="customer-wishlist"
    ),

    path(
        "wishlist/<int:product_id>/",
        WishlistDetailView.as_view(),
        name="customer-wishlist-detail"
    ),

    # CUSTOMER CART

    path(
        "cart/",
        CartView.as_view(),
        name="customer-cart"
    ),

    path(
        "cart/<int:product_id>/",
        CartDetailView.as_view(),
        name="customer-cart-detail"
    ),

    # ADMIN CUSTOMER MANAGEMENT

    path(
        "admin-customers/",
        AdminCustomerListView.as_view(),
        name="admin-customers"
    ),

    path(
        "admin-customers/<int:pk>/",
        DeleteCustomerView.as_view(),
        name="delete-customer"
    ),

    # ADMIN DASHBOARD

    path(
        "admin-dashboard/",
        AdminDashboardStats.as_view(),
        name="admin-dashboard"
    ),

    # CONTACT SUPPORT

    path(
        "contact/",
        ContactSupportView.as_view(),
        name="contact-support"
    ),

    # CORPORATE ENQUIRIES

    path(
        "admin-corporate-enquiries/",
        AdminCorporateEnquiryListView.as_view(),
        name="admin-corporate-enquiries"
    ),

    path(
        "admin-corporate-enquiries/<int:pk>/",
        AdminCorporateEnquiryDetailView.as_view(),
        name="admin-corporate-enquiry-detail"
    ),

    # PRODUCT ROUTER

    path("", include(router.urls)),

]
