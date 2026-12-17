
from django.urls import path

from .customer_shipping import customer_shipping_quote

from .views import (
    validate_pincode,
    create_order,
    verify_payment,
    payment_webhook,
    admin_orders,
    delete_order,
    UserOrdersView,
    track_order,
    update_order_tracking,
    test_shiprocket_connection,
    shiprocket_serviceability,
)

from .shiprocket_views import (
    create_shipment,
    fulfillment_review,
    list_shipments,
    shipment_details,
    manage_shipment,
    delivery_webhook,
)

from .invoice_views import (
    invoice_issue,
    invoice_download,
)


urlpatterns = [

    # ======================================
    # ORDER APIs
    # ======================================

    path(
        "create-order/",
        create_order
    ),

    path(
        "verify-payment/",
        verify_payment
    ),

    path(
        "webhook/",
        payment_webhook,
        name="payment-webhook"
    ),

    path(
        "admin-orders/",
        admin_orders
    ),

    path(
        "admin-orders/delete/<str:order_id>/",
        delete_order
    ),

    path(
        "my-orders/",
        UserOrdersView.as_view()
    ),

    path(
        "track/<str:order_id>/",
        track_order,
        name="track-order"
    ),

    path(
        "admin/update-tracking/<str:order_id>/",
        update_order_tracking,
        name="admin-update-order-tracking"
    ),

    # ======================================
    # INVOICE APIs
    # ======================================

    path(
        "admin/invoices/<str:order_id>/issue/",
        invoice_issue
    ),

    path(
        "invoices/<str:order_id>/download/",
        invoice_download
    ),

    # ======================================
    # SHIPROCKET CONNECTION APIs
    # ======================================

    path(
        "admin/shiprocket/test/",
        test_shiprocket_connection
    ),

    path(
        "admin/shiprocket/serviceability/",
        shiprocket_serviceability
    ),

    # ======================================
    # FULFILLMENT APPROVAL
    # ======================================

    path(
        "admin/shiprocket/fulfillment/<str:order_id>/",
        fulfillment_review
    ),

    # ======================================
    # SHIPMENT MANAGEMENT APIs
    # ======================================

    path(
        "admin/shiprocket/shipments/",
        list_shipments
    ),

    path(
        "admin/shiprocket/create/<str:order_id>/",
        create_shipment
    ),

    path(
        "admin/shiprocket/details/<str:order_id>/",
        shipment_details
    ),

    path(
        "admin/shiprocket/manage/<str:order_id>/<str:action>/",
        manage_shipment
    ),

    # ======================================
    # DELIVERY WEBHOOK
    # ======================================

    path(
        "delivery-webhook/",
        delivery_webhook,
        name="delivery-webhook"
    ),

    # ======================================
    # CUSTOMER SHIPPING QUOTE
    # ======================================

    path(
        "shipping/quote/",
        customer_shipping_quote,
        name="customer-shipping-quote"
    ),

        # ======================================
    # PINCODE VALIDATION API
    # ======================================

    path(
        "pincode/<str:pincode>/",
        validate_pincode,
        name="validate-pincode"
    ),

]
