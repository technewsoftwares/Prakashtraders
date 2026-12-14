
import re

from decimal import Decimal

from .billing import calculate_product_tax


def serialize_tax(result):

    return {
        key: str(value)
        for key, value in result.items()
    }


def calculate_invoice_totals(
    order,
    *,
    shipping_gst_rate,
    supply
):

    if order.is_test_order:
        raise ValueError("Test order is protected.")

    if supply not in ("intra", "inter"):
        raise ValueError(
            "Verified place of supply required."
        )

    if order.product_subtotal is None:
        raise ValueError(
            "Historical subtotal is unavailable."
        )

    lines = []

    subtotal = Decimal("0.00")

    totals = {
        "taxable_value": Decimal("0.00"),
        "cgst": Decimal("0.00"),
        "sgst": Decimal("0.00"),
        "igst": Decimal("0.00"),
        "tax": Decimal("0.00"),
        "total": Decimal("0.00"),
    }

    for item in order.items.all():

        snapshot = item.billing_snapshot

        if not isinstance(snapshot, dict):
            raise ValueError(
                "Missing billing snapshot."
            )

        if snapshot.get("verified") is not True:
            raise ValueError(
                "Unverified historical product tax."
            )

        if snapshot.get("pricing") != "inclusive":
            raise ValueError(
                "Unverified historical pricing."
            )

        if snapshot.get("supply") != supply:
            raise ValueError(
                "Historical place of supply mismatch."
            )

        sku = snapshot.get("sku")
        hsn = snapshot.get("hsn_code")

        if not sku or not re.fullmatch(
            r"[0-9]{4}|[0-9]{6}|[0-9]{8}",
            str(hsn or "")
        ):
            raise ValueError(
                "Verified SKU and HSN required."
            )

        if item.quantity <= 0 or item.price <= 0:
            raise ValueError("Invalid order item.")

        if (
            snapshot.get("quantity") != item.quantity
            or Decimal(str(snapshot["unit_price"]))
            != item.price
        ):
            raise ValueError(
                "Historical order item mismatch."
            )

        amount = item.price * item.quantity

        result = calculate_product_tax(
            amount=amount,
            gst_rate=snapshot.get("gst_rate"),
            pricing="inclusive",
            supply=supply
        )

        subtotal += amount

        for key in totals:
            totals[key] += result[key]

        lines.append({
            "name": item.product_name,
            "sku": sku,
            "hsn_code": hsn,
            "quantity": item.quantity,
            "unit_price": str(item.price),
            "gst_rate": snapshot["gst_rate"],
            **serialize_tax(result),
        })

    if not lines:
        raise ValueError("Order contains no items.")

    if subtotal != order.product_subtotal:
        raise ValueError(
            "Historical product subtotal mismatch."
        )

    shipping = calculate_product_tax(
        amount=order.shipping_charge,
        gst_rate=shipping_gst_rate,
        pricing="inclusive",
        supply=supply
    )

    for key in totals:
        totals[key] += shipping[key]

    if totals["total"] != order.total_amount:
        raise ValueError(
            "Invoice total does not match paid amount."
        )

    return {
        "lines": lines,
        "shipping": serialize_tax(shipping),
        "totals": serialize_tax(totals),
    }
