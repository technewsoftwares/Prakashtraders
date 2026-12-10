
import os
import requests

from django.core.cache import cache

SHIPROCKET_BASE_URL = (
    "https://apiv2.shiprocket.in/v1/external"
)


def get_shiprocket_token():

    token = cache.get("shiprocket_auth_token")

    if token:
        return token

    email = os.getenv("SHIPROCKET_EMAIL", "").strip()
    password = os.getenv("SHIPROCKET_PASSWORD", "")

    if not email or not password:
        raise RuntimeError(
            "Shiprocket credentials are missing"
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
            "Shiprocket connection failed"
        ) from None

    print(
        f"Shiprocket HTTP Status: {response.status_code}",
        flush=True
    )

    if not response.ok:
        raise RuntimeError(
            f"Shiprocket authentication failed: "
            f"HTTP {response.status_code}"
        )

    token = response.json().get("token")

    if not token:
        raise RuntimeError(
            "Shiprocket token not received"
        )

    cache.set(
        "shiprocket_auth_token",
        token,
        timeout=9 * 24 * 60 * 60,
    )

    return token
