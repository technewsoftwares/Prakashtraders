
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
