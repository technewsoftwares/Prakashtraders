
import os
import requests
import logging

from django.core.cache import cache

logger = logging.getLogger(__name__)

SHIPROCKET_BASE_URL = (
    "https://apiv2.shiprocket.in/v1/external"
)


def get_shiprocket_token(force_refresh=False):

    if not force_refresh:
        cached_token = cache.get(
            "shiprocket_auth_token"
        )

        if cached_token:
            return cached_token

    email = os.getenv(
        "SHIPROCKET_EMAIL", ""
    ).strip()

    password = os.getenv(
        "SHIPROCKET_PASSWORD", ""
    )

    if not email or not password:
        raise RuntimeError(
            "Shiprocket credentials missing in Render"
        )

    try:
        response = requests.post(
            f"{SHIPROCKET_BASE_URL}/auth/login",
            json={
                "email": email,
                "password": password,
            },
            timeout=30,
        )

    except requests.exceptions.RequestException:
        raise RuntimeError(
            "Unable to connect to Shiprocket"
        ) from None

    print(
        "SHIPROCKET HTTP STATUS:",
        response.status_code,
        flush=True
    )

    if not response.ok:
        raise RuntimeError(
            f"Shiprocket authentication failed: "
            f"HTTP {response.status_code}"
        )

    try:
        token = response.json().get("token")
    except ValueError:
        raise RuntimeError(
            "Invalid Shiprocket response"
        ) from None

    if not token:
        raise RuntimeError(
            "Shiprocket token not received"
        )

    cache.set(
        "shiprocket_auth_token",
        token,
        timeout=9 * 24 * 60 * 60,
    )

    print(
        "SHIPROCKET CONNECTED SUCCESSFULLY",
        flush=True
    )

    return token


# =====================================
# SHIPROCKET SERVICEABILITY CHECK
# =====================================

def check_serviceability(
    delivery_pincode,
    weight,
    length,
    breadth,
    height,
    cod=0
):

    pickup_pincode = os.getenv(
        "SHIPROCKET_PICKUP_PINCODE", ""
    ).strip()

    if not pickup_pincode:
        raise RuntimeError(
            "Pickup PIN code is missing"
        )

    params = {
        "pickup_postcode": pickup_pincode,
        "delivery_postcode": delivery_pincode,
        "weight": weight,
        "length": length,
        "breadth": breadth,
        "height": height,
        "cod": cod,
    }

    for attempt in range(2):

        token = get_shiprocket_token(
            force_refresh=(attempt == 1)
        )

        try:
            response = requests.get(
                f"{SHIPROCKET_BASE_URL}/courier/serviceability/",
                headers={
                    "Authorization": f"Bearer {token}",
                    "Content-Type": "application/json",
                },
                params=params,
                timeout=30,
            )

        except requests.exceptions.RequestException:
            raise RuntimeError(
                "Unable to connect to Shiprocket"
            ) from None

        if response.status_code == 401 and attempt == 0:
            continue

        break

    if not response.ok:
        raise RuntimeError(
            f"Serviceability check failed: "
            f"HTTP {response.status_code}"
        )

    result = response.json()

    couriers = result.get("data", {}).get(
        "available_courier_companies", []
    )

    available_couriers = []

    for courier in couriers:

        available_couriers.append({
            "courier_id": courier.get(
                "courier_company_id"
            ),
            "courier_name": courier.get(
                "courier_name"
            ),
            "shipping_charge": courier.get("rate"),
            "estimated_delivery_days": courier.get(
                "estimated_delivery_days"
            ),
            "estimated_delivery_date": courier.get("etd"),
        })

    return {
        "serviceable": bool(available_couriers),
        "pickup_pincode": pickup_pincode,
        "delivery_pincode": delivery_pincode,
        "available_couriers": available_couriers,
    }


# =====================================
# PREPARE SHIPROCKET ORDER
# =====================================

def prepare_shiprocket_order(
    order,
    weight,
    length,
    breadth,
    height
):

    from .billing import require_verified_billing
    require_verified_billing()

    pickup_location = os.getenv(
        "SHIPROCKET_PICKUP_LOCATION", ""
    ).strip()

    if not pickup_location:
        raise ValueError(
            "Shiprocket pickup location is missing."
        )

    if order.status != "PAID":
        raise ValueError(
            "Only paid orders can be shipped."
        )

    if order.tracking_updates.filter(
        status__in=["CANCELLED", "DELIVERED", "SHIPPED",
                    "OUT_FOR_DELIVERY"]
    ).exists():
        raise ValueError(
            "This order is not eligible for shipment creation."
        )

    required_fields = {
        "Customer name": order.name,
        "Mobile number": order.mobile,
        "Email": order.email,
        "Address": order.address,
        "City": order.city,
        "State": order.state,
        "Pincode": order.pincode,
    }

    for field, value in required_fields.items():

        if not str(value or "").strip():
            raise ValueError(f"{field} is missing.")

    if not (
        len(order.pincode) == 6
        and order.pincode.isascii()
        and order.pincode.isdigit()
        and order.pincode[0] != "0"
    ):
        raise ValueError("Invalid delivery pincode.")

    if not (
        len(order.mobile) == 10
        and order.mobile.isascii()
        and order.mobile.isdigit()
    ):
        raise ValueError("Invalid mobile number.")

    from decimal import Decimal

    dimensions = [
        Decimal(str(value))
        for value in [weight, length, breadth, height]
    ]

    if any(
        not value.is_finite() or value <= 0
        for value in dimensions
    ):
        raise ValueError("Invalid package measurements.")

    order_items = []
    subtotal = Decimal("0.00")

    for item in order.items.all():

        if not item.product_name.strip():
            raise ValueError("Product name is missing.")

        if item.quantity <= 0 or item.price <= 0:
            raise ValueError("Invalid order item.")

        subtotal += item.price * item.quantity

        order_items.append({
            "name": item.product_name,
            "sku": f"PT-ITEM-{item.id}",
            "units": item.quantity,
            "selling_price": float(item.price),
            "discount": 0,
            "tax": 0,
            "hsn": ""
        })

    if not order_items:
        raise ValueError("Order contains no products.")

    expected_subtotal = (
        order.product_subtotal
        if order.product_subtotal is not None
        else order.total_amount
    )

    if subtotal != expected_subtotal:
        raise ValueError(
            "Product subtotal does not match order items."
        )

    if subtotal + order.shipping_charge != order.total_amount:
        raise ValueError(
            "Order total does not match product and shipping charges."
        )

    payload = {
        "order_id": order.order_id,
        "order_date": order.created_at.strftime(
            "%Y-%m-%d %H:%M"
        ),
        "pickup_location": pickup_location,

        "billing_customer_name": order.name,
        "billing_last_name": "",
        "billing_address": order.address,
        "billing_address_2": "",
        "billing_city": order.city,
        "billing_pincode": order.pincode,
        "billing_state": order.state,
        "billing_country": "India",
        "billing_email": order.email,
        "billing_phone": order.mobile,

        "shipping_is_billing": True,

        "order_items": order_items,

        "payment_method": "Prepaid",

        "shipping_charges": float(order.shipping_charge),
        "giftwrap_charges": 0,
        "transaction_charges": 0,
        "total_discount": 0,

        "sub_total": float(subtotal),

        "length": float(dimensions[1]),
        "breadth": float(dimensions[2]),
        "height": float(dimensions[3]),
        "weight": float(dimensions[0]),
    }

    return payload


# =====================================
# SHIPROCKET API REQUEST HELPER
# =====================================

def shiprocket_request(method, endpoint, payload=None):

    for attempt in range(2):

        token = get_shiprocket_token(
            force_refresh=(attempt == 1)
        )

        try:
            response = requests.request(
                method=method,
                url=f"{SHIPROCKET_BASE_URL}/{endpoint.lstrip('/')}",
                headers={
                    "Authorization": f"Bearer {token}",
                    "Content-Type": "application/json",
                },
                json=payload,
                timeout=30
            )

        except requests.exceptions.RequestException:
            raise RuntimeError(
                "Shiprocket request failed. "
                "Check the Shiprocket dashboard before retrying."
            ) from None

        if response.status_code == 401 and attempt == 0:
            continue

        break

    if not response.ok:
        logger.warning(
            "Shiprocket endpoint %s returned HTTP %s",
            endpoint,
            response.status_code
        )

        raise RuntimeError(
            f"Shiprocket returned HTTP {response.status_code}"
        )

    if response.status_code == 204:
        return {"accepted": True}

    try:
        return response.json()
    except ValueError:
        raise RuntimeError(
            "Invalid response from Shiprocket."
        ) from None


# =====================================
# CREATE ORDER
# =====================================

def create_shiprocket_order(payload):

    result = shiprocket_request(
        "POST",
        "orders/create/adhoc",
        payload
    )

    if not result.get("order_id") or not result.get("shipment_id"):
        raise RuntimeError(
            "Shiprocket order creation could not be confirmed."
        )

    return result


# =====================================
# ASSIGN COURIER AND GENERATE AWB
# =====================================

def assign_shiprocket_awb(shipment_id, courier_id):

    return shiprocket_request(
        "POST",
        "courier/assign/awb",
        {
            "shipment_id": int(shipment_id),
            "courier_id": int(courier_id),
        }
    )


# =====================================
# GENERATE SHIPPING LABEL
# =====================================

def generate_shiprocket_label(shipment_id):

    return shiprocket_request(
        "POST",
        "courier/generate/label",
        {
            "shipment_id": [int(shipment_id)]
        }
    )


# =====================================
# GENERATE INVOICE
# =====================================

def generate_shiprocket_invoice(order_id):

    return shiprocket_request(
        "POST",
        "orders/print/invoice",
        {
            "ids": [int(order_id)]
        }
    )


# =====================================
# SCHEDULE PICKUP
# =====================================

def schedule_shiprocket_pickup(shipment_id):

    return shiprocket_request(
        "POST",
        "courier/generate/pickup",
        {
            "shipment_id": [int(shipment_id)]
        }
    )


# =====================================
# GENERATE MANIFEST
# =====================================

def generate_shiprocket_manifest(shipment_id):

    return shiprocket_request(
        "POST",
        "manifests/generate",
        {
            "shipment_id": [int(shipment_id)]
        }
    )


# =====================================
# TRACK SHIPMENT
# =====================================

def track_shiprocket_shipment(awb_code):

    from urllib.parse import quote

    return shiprocket_request(
        "GET",
        f"courier/track/awb/{quote(str(awb_code), safe='')}"
    )


# =====================================
# CANCEL SHIPMENT
# =====================================

def cancel_shiprocket_shipment(awb_code):

    return shiprocket_request(
        "POST",
        "orders/cancel/shipment/awbs",
        {
            "awbs": [str(awb_code)]
        }
    )


def cancel_shiprocket_order(order_id):

    return shiprocket_request(
        "POST",
        "orders/cancel",
        {
            "ids": [int(order_id)]
        }
    )

