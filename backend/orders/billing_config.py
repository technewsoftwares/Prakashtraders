
import os
import re
from decimal import Decimal, InvalidOperation


def env(name, default=""):
    return os.environ.get(name, default).strip()


def billing_status():

    config = {
        "enabled": (
            env("BILLING_ENABLED", "false").lower()
            == "true"
        ),
        "business_name": env(
            "BILLING_BUSINESS_NAME",
            "Prakash Traders"
        ),
        "registration": env(
            "BILLING_GST_REGISTRATION",
            "unknown"
        ),
        "gstin": env("BILLING_GSTIN").upper(),
        "address": env("BILLING_ADDRESS"),
        "state_code": env("BILLING_STATE_CODE"),
        "pricing": env(
            "BILLING_PRICE_TREATMENT",
            "unknown"
        ),
        "shipping_treatment": env(
            "BILLING_SHIPPING_TREATMENT",
            "unknown"
        ),
        "shipping_gst_rate": env(
            "BILLING_SHIPPING_GST_RATE"
        ),
        "invoice_prefix": "PT",
    }

    errors = []

    if not config["enabled"]:
        errors.append("Billing is disabled.")

    if config["registration"] != "regular":
        errors.append(
            "Regular GST registration is not verified."
        )

    if not re.fullmatch(
        r"[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]",
        config["gstin"]
    ):
        errors.append("Valid GSTIN format required.")

    if not config["address"]:
        errors.append("Registered address required.")

    if not re.fullmatch(
        r"[0-9]{2}",
        config["state_code"]
    ):
        errors.append("Seller state code required.")

    if config["gstin"][:2] != config["state_code"]:
        errors.append("GSTIN state code mismatch.")

    if config["pricing"] != "inclusive":
        errors.append(
            "GST-inclusive pricing must be verified "
            "for the existing checkout."
        )

    if config["shipping_treatment"] != "inclusive":
        errors.append(
            "Shipping tax treatment is not verified."
        )

    try:
        rate = Decimal(config["shipping_gst_rate"])

        if not rate.is_finite() or not 0 <= rate <= 100:
            raise ValueError()

    except (InvalidOperation, ValueError):
        errors.append(
            "Verified shipping GST rate required."
        )

    config["ready"] = not errors
    config["errors"] = errors

    return config


def require_billing_configuration():

    config = billing_status()

    if not config["ready"]:
        raise ValueError(
            " ".join(config["errors"])
        )

    return config
