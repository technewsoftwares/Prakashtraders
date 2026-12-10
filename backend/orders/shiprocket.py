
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

