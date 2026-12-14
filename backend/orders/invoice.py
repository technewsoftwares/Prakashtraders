
from datetime import date
from zoneinfo import ZoneInfo

import base64
import hashlib


def financial_year(day: date):

    start = (
        day.year
        if day.month >= 4
        else day.year - 1
    )

    return (
        f"{start % 100:02d}-"
        f"{(start + 1) % 100:02d}"
    )


def format_invoice_number(day: date, sequence: int):

    if (
        type(sequence) is not int
        or not 1 <= sequence <= 999999
    ):
        raise ValueError(
            "Invalid invoice sequence."
        )

    return (
        f"PT/{financial_year(day)}/"
        f"{sequence:06d}"
    )


def issue_invoice(order_id):

    from django.db import transaction
    from django.utils import timezone

    from .models import (
        Order,
        SalesInvoice,
        Transaction,
    )

    from .billing import require_verified_billing

    from .billing_config import (
        require_billing_configuration
    )

    from .invoice_numbering import (
        allocate_invoice_number
    )

    from .invoice_tax import (
        calculate_invoice_totals
    )

    from .invoice_pdf import render_invoice_pdf

    with transaction.atomic():

        order = (
            Order.objects
            .select_for_update()
            .get(order_id=order_id)
        )

        if order.is_test_order:
            raise ValueError(
                "Test orders cannot receive invoices."
            )

        existing = (
            SalesInvoice.objects
            .filter(order=order)
            .first()
        )

        if existing:
            return existing

        if order.status != "PAID":
            raise ValueError(
                "Order is not paid."
            )

        if not order.fulfillment_approved:
            raise ValueError(
                "Fulfillment approval required."
            )

        if order.tracking_updates.filter(
            status="CANCELLED"
        ).exists():

            raise ValueError(
                "Cancelled order."
            )

        payment = (
            Transaction.objects
            .select_for_update()
            .filter(
                order=order,
                status="PAID"
            )
            .first()
        )

        if (
            payment is None
            or not payment.transaction_id
            or payment.amount != order.total_amount
        ):

            raise ValueError(
                "Valid payment required."
            )

        config = require_billing_configuration()

        # Mandatory activation gate.
        # Preserve until the verified checkout
        # snapshots and payment workflow are ready.

        require_verified_billing()

        items = list(order.items.all())

        if not items:
            raise ValueError("No order items.")

        first_snapshot = (
            items[0].billing_snapshot or {}
        )

        supply = first_snapshot.get("supply")

        place_of_supply = first_snapshot.get(
            "place_of_supply"
        )

        if not place_of_supply:

            raise ValueError(
                "Verified place of supply required."
            )

        shipping_rate = first_snapshot.get(
            "shipping_gst_rate"
        )

        if shipping_rate is None:

            raise ValueError(
                "Historical shipping tax required."
            )

        seller = first_snapshot.get("seller")

        if not isinstance(seller, dict):

            raise ValueError(
                "Historical seller details required."
            )

        for key in (
            "business_name",
            "gstin",
            "address",
            "state_code"
        ):

            if (
                not seller.get(key)
                or seller[key] != config[key]
            ):

                raise ValueError(
                    "Seller configuration mismatch."
                )

        for item in items:

            snapshot = item.billing_snapshot or {}

            if (
                snapshot.get("seller") != seller
                or snapshot.get("place_of_supply")
                    != place_of_supply
                or snapshot.get("shipping_gst_rate")
                    != shipping_rate
            ):

                raise ValueError(
                    "Historical billing mismatch."
                )

        calculated = calculate_invoice_totals(

            order,

            shipping_gst_rate=shipping_rate,

            supply=supply

        )

        number = allocate_invoice_number()

        today = timezone.now().astimezone(
            ZoneInfo("Asia/Kolkata")
        ).date()

        snapshot = {

            "version": 1,

            "verified": True,

            "number": number,

            "date": today.isoformat(),

            "order_id": order.order_id,

            "seller": seller,

            "customer": {

                "name": order.name,

                "address": order.address,

                "city": order.city,

                "state": order.state,

                "pincode": order.pincode,

            },

            "place_of_supply": place_of_supply,

            "supply": supply,

            **calculated,

        }

        pdf = render_invoice_pdf(snapshot)

        snapshot["pdf_base64"] = (
            base64.b64encode(pdf)
            .decode("ascii")
        )

        snapshot["pdf_sha256"] = (
            hashlib.sha256(pdf).hexdigest()
        )

        invoice = SalesInvoice.objects.create(

            order=order,

            number=number,

            snapshot=snapshot

        )

        return invoice
