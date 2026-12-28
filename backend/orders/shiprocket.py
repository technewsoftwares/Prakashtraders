import os
import requests
import logging
from decimal import Decimal, InvalidOperation
from urllib.parse import quote
from django.core.cache import cache

logger = logging.getLogger(__name__)

# ==========================================
# SHIPROCKET BASE URL
# ==========================================
SHIPROCKET_BASE_URL = (
    "https://apiv2.shiprocket.in/v1/external"
)

# ==========================================
# SHIPROCKET AUTHENTICATION
# ==========================================
def get_shiprocket_token(force_refresh=False):
    if not force_refresh:
        cached_token = cache.get(
            "shiprocket_auth_token"
        )
        if cached_token:
            return cached_token
    email = os.getenv(
        "SHIPROCKET_EMAIL",
        ""
    ).strip()
    password = os.getenv(
        "SHIPROCKET_PASSWORD",
        ""
    ).strip()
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
        flush=True,
    )
    if not response.ok:
        raise RuntimeError(
            f"Shiprocket authentication failed: "
            f"HTTP {response.status_code}"
        )
    try:
        data = response.json()
        if not isinstance(data, dict):
            raise ValueError(
                "Invalid authentication response"
            )
        token = data.get("token")
    except ValueError:
        raise RuntimeError(
            "Invalid Shiprocket response"
        ) from None
    if not isinstance(token, str) or not token.strip():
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
        flush=True,
    )
    return token

# ==========================================
# SHIPROCKET SERVICEABILITY CHECK
# ==========================================
def _positive_id(value):
    if type(value) not in (str, int):
        raise ValueError("Invalid Shiprocket identifier.")
    text = str(value)
    if not text.isascii() or not text.isdigit() or len(text) > 20 or int(text) < 1:
        raise ValueError("Invalid Shiprocket identifier.")
    return int(text)


def check_serviceability(
    delivery_pincode,
    weight,
    length,
    breadth,
    height,
    cod=0,
):
    pickup_pincode = os.getenv(
        "SHIPROCKET_PICKUP_PINCODE",
        ""
    ).strip()
    if not pickup_pincode:
        raise RuntimeError(
            "Pickup PIN code is missing"
        )
    # ======================================
    # DELIVERY QUOTATION PARAMETERS
    # ======================================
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
    # ======================================
    # VALIDATE SHIPROCKET RESPONSE
    # ======================================
    try:
        result = response.json()
    except ValueError:
        raise RuntimeError(
            "Invalid Shiprocket serviceability response."
        ) from None
    if not isinstance(result, dict):
        raise RuntimeError(
            "Invalid Shiprocket serviceability response."
        )
    courier_data = result.get("data", {})
    if not isinstance(courier_data, dict):
        raise RuntimeError(
            "Invalid Shiprocket courier information."
        )
    couriers = courier_data.get(
        "available_courier_companies",
        []
    )
    if not isinstance(couriers, list):
        raise RuntimeError(
            "Invalid Shiprocket courier list."
        )
    available_couriers = []
    # ======================================
    # ACTUAL MERCHANT COURIER RATES
    # ======================================
    for courier in couriers:
        if not isinstance(courier, dict):
            continue
        name = courier.get("courier_name")
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 150:
            continue
        try:
            carrier = _positive_id(courier.get("courier_company_id"))
            charge = Decimal(
                str(courier.get("rate"))
            )
            if not charge.is_finite() or not 0 <= charge <= Decimal("99999999.99"):
                continue
            charge = charge.quantize(
                Decimal("0.01")
            )
        except (
            InvalidOperation,
            TypeError,
            ValueError,
        ):
            continue
        available_couriers.append({
            "courier_id": carrier,
            "courier_name": name.strip(),
            # Preserve the actual Shiprocket courier rate.
            # This is the estimated merchant delivery cost.
            # Do not replace this value with zero.
            "shipping_charge": float(charge),
            "estimated_delivery_days": courier.get(
                "estimated_delivery_days"
            ),
            "estimated_delivery_date": courier.get(
                "etd"
            ),
        })
    return {
        "serviceable": bool(
            available_couriers
        ),
        "pickup_pincode": pickup_pincode,
        "delivery_pincode": delivery_pincode,
        "available_couriers": available_couriers,
    }

# ==========================================
# PREPARE SHIPROCKET ORDER
# ==========================================
def prepare_shiprocket_order(
    order,
    weight,
    length,
    breadth,
    height,
):
    # ======================================
    # BILLING SAFETY
    # ======================================
    from .external_billing import require_shipping_documents
    if order.is_test_order:
        raise ValueError("Test orders cannot be shipped.")
    _positive_id(order.selected_courier_id)
    if not (order.selected_courier_name or "").strip():
        raise ValueError("Select a courier in fulfillment approval.")
    documents = require_shipping_documents(order)
    # ======================================
    # PICKUP LOCATION
    # ======================================
    pickup_location = os.getenv(
        "SHIPROCKET_PICKUP_LOCATION",
        ""
    ).strip()
    if not pickup_location:
        raise ValueError(
            "Shiprocket pickup location is missing."
        )
    # ======================================
    # PAID ORDER VALIDATION
    # ======================================
    if order.status != "PAID":
        raise ValueError(
            "Only paid orders can be shipped."
        )
    if order.tracking_updates.filter(
        status__in=[
            "CANCELLED",
            "DELIVERED",
            "SHIPPED",
            "OUT_FOR_DELIVERY",
        ]
    ).exists():
        raise ValueError(
            "This order is not eligible for shipment creation."
        )
    # ======================================
    # CUSTOMER ADDRESS VALIDATION
    # ======================================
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
            raise ValueError(
                f"{field} is missing."
            )
    # ======================================
    # PIN CODE VALIDATION
    # ======================================
    if not (
        len(order.pincode) == 6
        and order.pincode.isascii()
        and order.pincode.isdigit()
        and order.pincode[0] != "0"
    ):
        raise ValueError(
            "Invalid delivery pincode."
        )
    # ======================================
    # MOBILE NUMBER VALIDATION
    # ======================================
    if not (
        len(order.mobile) == 10
        and order.mobile.isascii()
        and order.mobile.isdigit()
    ):
        raise ValueError(
            "Invalid mobile number."
        )
    # ======================================
    # VERIFY PACKAGE MEASUREMENTS
    # ======================================
    try:
        dimensions = [
            Decimal(str(value))
            for value in [
                weight,
                length,
                breadth,
                height,
            ]
        ]
    except (
        InvalidOperation,
        TypeError,
        ValueError,
    ):
        raise ValueError(
            "Invalid package measurements."
        )
    if any(
        not value.is_finite()
        or value <= 0
        for value in dimensions
    ):
        raise ValueError(
            "Invalid package measurements."
        )
    # ======================================
    # PREPARE ORDER PRODUCTS
    # ======================================
    try:
        saved = [Decimal(str(order.package_details[k]))
                 for k in ("weight", "length", "breadth", "height")]
        if any(not n.is_finite() for n in saved) or saved != dimensions:
            raise ValueError("Package differs from the approved measurements.")
    except (KeyError, TypeError, InvalidOperation) as exc:
        raise ValueError("Missing or invalid checkout measurements.") from exc

    order_items = []
    subtotal = Decimal("0.00")
    for item in order.items.all():
        if not item.product_name.strip():
            raise ValueError(
                "Product name is missing."
            )
        if (
            item.quantity <= 0
            or item.price is None
            or not item.price.is_finite()
            or item.price <= 0
        ):
            raise ValueError(
                "Invalid order item."
            )
        subtotal += item.price * item.quantity
        order_items.append({
            "name": item.product_name,
            "sku": (
                f"PT-PRODUCT-{item.billing_snapshot['product_id']}"
                if isinstance(item.billing_snapshot, dict)
                and type(item.billing_snapshot.get("product_id")) is int
                and item.billing_snapshot["product_id"] > 0
                else f"PT-ITEM-{item.id}"
            ),
            "units": item.quantity,
            "selling_price": float(item.price),
            "discount": 0,
        })
    if not order_items:
        raise ValueError(
            "Order contains no products."
        )
    # ======================================
    # VERIFY PRODUCT SUBTOTAL
    # ======================================
    expected_subtotal = (
        order.product_subtotal
        if order.product_subtotal is not None
        else order.total_amount
    )
    if subtotal != expected_subtotal:
        raise ValueError(
            "Product subtotal does not match order items."
        )
    # ======================================
    # CUSTOMER DELIVERY CHARGE
    # ======================================
    try:
        customer_shipping_charge = Decimal(
            str(order.shipping_charge)
        )
    except (
        InvalidOperation,
        TypeError,
        ValueError,
    ):
        raise ValueError(
            "Invalid customer delivery charge."
        )
    if (
        not customer_shipping_charge.is_finite()
        or customer_shipping_charge < 0
    ):
        raise ValueError(
            "Invalid customer delivery charge."
        )
    # ======================================
    # VERIFY COMPLETE ORDER TOTAL
    # ======================================
    if (
        subtotal + customer_shipping_charge
        != order.total_amount
    ):
        raise ValueError(
            "Order total does not match product and delivery charges."
        )
    # ======================================
    # SHIPROCKET SHIPMENT PAYLOAD
    # ======================================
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
        # Customer already paid through Cashfree
        "payment_method": "Prepaid",
        # ==================================
        # FREE DELIVERY FOR NEW ORDERS
        # ==================================
        "shipping_charges": float(
            customer_shipping_charge
        ),
        "giftwrap_charges": 0,
        "transaction_charges": 0,
        "total_discount": 0,
        # Product selling price
        "sub_total": float(subtotal),
        # Verified package measurements
        "length": float(dimensions[1]),
        "breadth": float(dimensions[2]),
        "height": float(dimensions[3]),
        "weight": float(dimensions[0]),
    }
    if documents["invoice_number"]:
        payload["invoice_number"] = documents["invoice_number"]
    if documents["ewaybill_number"]:
        payload["ewaybill_no"] = documents["ewaybill_number"]
    return payload

# ==========================================
# SHIPROCKET API REQUEST HELPER
# ==========================================
def shiprocket_request(
    method,
    endpoint,
    payload=None
):
    if method.upper() != "GET" and os.getenv(
        "SHIPROCKET_LIVE_ENABLED", "false"
    ).strip().lower() != "true":
        raise RuntimeError("Live Shiprocket actions are disabled.")

    for attempt in range(2):
        token = get_shiprocket_token(
            force_refresh=(attempt == 1)
        )
        try:
            response = requests.request(
                method=method,
                url=(
                    f"{SHIPROCKET_BASE_URL}/"
                    f"{endpoint.lstrip('/')}"
                ),
                headers={
                    "Authorization": f"Bearer {token}",
                    "Content-Type": "application/json",
                },
                json=payload,
                timeout=30,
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
            response.status_code,
        )
        raise RuntimeError(
            f"Shiprocket returned HTTP {response.status_code}"
        )
    if response.status_code == 204:
        return {
            "accepted": True
        }
    try:
        return response.json()
    except ValueError:
        raise RuntimeError(
            "Invalid response from Shiprocket."
        ) from None

# ==========================================
# CREATE SHIPROCKET ORDER
# ==========================================
def create_shiprocket_order(payload):
    result = shiprocket_request(
        "POST",
        "orders/create/adhoc",
        payload,
    )
    if (
        not isinstance(result, dict)
        or not result.get("order_id")
        or not result.get("shipment_id")
    ):
        raise RuntimeError(
            "Shiprocket order creation could not be confirmed."
        )
    if result.get("awb_code") or result.get("awb"):
        # Step 4 records REVIEW_REQUIRED on uncertain creation. Do not
        # assign another AWB until the existing booking is reconciled.
        raise RuntimeError(
            "Unexpected AWB on creation. Review Shiprocket before retrying. "
            f"Shipment ID {result['shipment_id']}"
        )
    return result

# ==========================================
# ASSIGN COURIER AND GENERATE AWB
# ==========================================
def assign_shiprocket_awb(
    shipment_id,
    courier_id
):
    carrier = _positive_id(courier_id)
    shipment = _positive_id(shipment_id)
    result = shiprocket_request(
        "POST",
        "courier/assign/awb",
        {"shipment_id": shipment, "courier_id": carrier},
    )
    response = result.get("response") if isinstance(result, dict) else None
    data = response.get("data") if isinstance(response, dict) else None
    if not isinstance(data, dict) or str(result.get("awb_assign_status", 1)) != "1":
        raise RuntimeError("AWB unconfirmed. Review Shiprocket before retrying.")
    code = data.get("awb_code")
    if type(code) not in (str, int) or not code or not 1 <= len(str(code).strip()) <= 100:
        raise RuntimeError("Invalid AWB. Review Shiprocket before retrying.")
    for key, expected in (("courier_company_id", carrier), ("courier_id", carrier),
                          ("shipment_id", shipment)):
        if key in data and str(data[key]) != str(expected):
            raise RuntimeError("AWB details differ. Review Shiprocket before retrying.")
    data["awb_code"] = str(code).strip()
    return result


# ==========================================
# GENERATE SHIPPING LABEL
# ==========================================
def generate_shiprocket_label(shipment_id):
    return shiprocket_request(
        "POST",
        "courier/generate/label",
        {
            "shipment_id": [
                int(shipment_id)
            ],
        }
    )

# ==========================================
# GENERATE INVOICE
# ==========================================
def generate_shiprocket_invoice(order_id):
    # Existing billing protection must be satisfied
    from .billing import require_verified_billing
    require_verified_billing()
    return shiprocket_request(
        "POST",
        "orders/print/invoice",
        {
            "ids": [
                int(order_id)
            ],
        }
    )

# ==========================================
# SCHEDULE PICKUP
# ==========================================
def schedule_shiprocket_pickup(shipment_id):
    return shiprocket_request(
        "POST",
        "courier/generate/pickup",
        {
            "shipment_id": [
                int(shipment_id)
            ],
        }
    )

# ==========================================
# GENERATE MANIFEST
# ==========================================
def generate_shiprocket_manifest(shipment_id):
    return shiprocket_request(
        "POST",
        "manifests/generate",
        {
            "shipment_id": [
                int(shipment_id)
            ],
        }
    )

# ==========================================
# TRACK SHIPMENT
# ==========================================
def track_shiprocket_shipment(awb_code):
    return shiprocket_request(
        "GET",
        f"courier/track/awb/{quote(str(awb_code), safe='')}",
    )

# ==========================================
# CANCEL SHIPMENT
# ==========================================
def cancel_shiprocket_shipment(awb_code):
    return shiprocket_request(
        "POST",
        "orders/cancel/shipment/awbs",
        {
            "awbs": [
                str(awb_code)
            ],
        }
    )

# ==========================================
# CANCEL SHIPROCKET ORDER
# ==========================================
def cancel_shiprocket_order(order_id):
    return shiprocket_request(
        "POST",
        "orders/cancel",
        {
            "ids": [
                int(order_id)
            ],
        }
    )
