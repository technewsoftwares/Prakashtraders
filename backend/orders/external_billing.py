"""External invoice records; the website does not issue GST invoices in this mode."""
import base64
import binascii
import hashlib
import json
import os
import re
from decimal import Decimal, InvalidOperation

# Preserve the project’s existing protected historical orders.
PROTECTED_ORDERS = {
    "ORD_41c1592ccb", "ORD_68832c36c0", "ORD_19115642da",
    "ORD_1a64c24441", "ORD_518dc9fee3", "ORD_9693a183b7",
    "ORD_97da4b1e93", "ORD_e33ccb650c",
}

MAX_PDF_BYTES = 4_000_000
MAX_ENCODED_BYTES = 4 * ((MAX_PDF_BYTES + 2) // 3)


def external_mode():
    return os.getenv("BILLING_MODE", "").strip().lower() == "external"


def verify_invoice_pdf(encoded):
    if not isinstance(encoded, str) or not encoded or len(encoded) > MAX_ENCODED_BYTES:
        raise ValueError("Upload a PDF invoice of at most 4 MB.")
    try:
        pdf = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error) as exc:
        raise ValueError("Invalid PDF encoding.") from exc
    if len(pdf) > MAX_PDF_BYTES or not pdf.startswith(b"%PDF-") or b"%%EOF" not in pdf[-2048:]:
        raise ValueError("Invalid PDF invoice.")
    return pdf


def invoice_total(value):
    try:
        amount = Decimal(str(value))
        if not amount.is_finite() or amount <= 0 or amount != amount.quantize(Decimal("0.01")):
            raise ValueError("Invalid invoice total.")
        return amount
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValueError("Enter the actual invoice total.") from exc


def invoice_number(value):
    if not isinstance(value, str):
        raise ValueError("Enter the invoice number.")
    number = value.strip()
    if not re.fullmatch(r"[A-Za-z0-9/-]{1,16}", number) or not any(c.isalnum() for c in number):
        raise ValueError("Invoice number must be 1–16 letters, digits, slash or hyphen.")
    return number


def actual_payment(order):
    from .models import Transaction
    if order.is_test_order or order.order_id in PROTECTED_ORDERS or order.status != "PAID":
        raise ValueError("Only genuine paid orders are eligible.")
    if order.tracking_updates.filter(status="CANCELLED").exists():
        raise ValueError("Cancelled order.")
    payment = Transaction.objects.filter(order=order, status="PAID", amount=order.total_amount).first()
    if payment is None or not payment.transaction_id:
        raise ValueError("Verified local payment record required.")
    return payment


def require_external_invoice(order):
    from .models import SalesInvoice
    if not external_mode():
        raise ValueError("External billing mode is not enabled.")
    payment = actual_payment(order)
    invoice = SalesInvoice.objects.filter(order=order).first()
    if invoice is None:
        raise ValueError("Upload the actual invoice issued by Prakash Traders before approval.")
    snapshot = invoice.snapshot
    if (
        not isinstance(snapshot, dict)
        or snapshot.get("source") != "external"
        or snapshot.get("verified") is not True
        or snapshot.get("admin_attested") is not True
        or snapshot.get("order_id") != order.order_id
        or snapshot.get("number") != invoice.number
        or snapshot.get("payment_id") != str(payment.transaction_id)
        or not snapshot.get("reviewed_by")
        or invoice_total(snapshot.get("total")) != order.total_amount
    ):
        raise ValueError("External invoice record does not match this order.")
    pdf = verify_invoice_pdf(snapshot.get("pdf_base64"))
    if hashlib.sha256(pdf).hexdigest() != snapshot.get("pdf_sha256"):
        raise ValueError("External invoice integrity check failed.")
    return invoice


# Store the admin confirmation alongside the existing immutable checkout
# package snapshot. No new database columns are needed. This is not an invoice.
DOCUMENT_KEY = "_fulfillment_documents"


def _optional_references(number, ewaybill):
    if not isinstance(number, str) or not isinstance(ewaybill, str):
        raise ValueError("Invalid document references.")
    number = number.strip()
    ewaybill = ewaybill.strip()
    if number:
        number = invoice_number(number)
    if ewaybill and not re.fullmatch(r"[0-9]{12}", ewaybill):
        raise ValueError("Enter the actual e-way bill number if applicable.")
    return number, ewaybill


def _order_fingerprint(order, payment):
    package = order.package_details
    if not isinstance(package, dict):
        raise ValueError("Missing checkout package.")
    try:
        measurements = {key: str(package[key]) for key in ("weight", "length", "breadth", "height")}
    except KeyError as exc:
        raise ValueError("Missing package measurements.") from exc

    items = [
        [str(item.pk), item.product_name, str(item.price), item.quantity]
        for item in order.items.order_by("pk")
    ]
    if not items:
        raise ValueError("No order items.")
    snapshot = {
        "order_id": order.order_id,
        "cashfree_order_id": order.cashfree_order_id,
        "user_id": order.user_id,
        "name": order.name,
        "mobile": order.mobile,
        "email": order.email,
        "address": order.address,
        "city": order.city,
        "district": order.district,
        "state": order.state,
        "pincode": order.pincode,
        "subtotal": str(order.product_subtotal),
        "delivery_charge": str(order.shipping_charge),
        "total": str(order.total_amount),
        "payment_id": str(payment.transaction_id),
        "courier_id": str(order.selected_courier_id),
        "courier_name": order.selected_courier_name,
        "measurements": measurements,
        "items": items,
    }
    canonical = json.dumps(snapshot, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def record_shipping_documents(order, staff, data):
    from django.utils import timezone
    from .models import SalesInvoice

    if not external_mode():
        raise ValueError("External billing mode is not enabled.")
    if data.get("documents_ready") is not True:
        raise ValueError("Confirm that the required billing and delivery documents are ready.")
    if not getattr(staff, "is_staff", False) or not staff.pk:
        raise ValueError("Administrator confirmation required.")

    payment = actual_payment(order)
    number, ewaybill = _optional_references(
        data.get("invoice_number", ""), data.get("ewaybill_number", "")
    )

    # Previously uploaded external invoices remain available. Do not
    # silently replace an existing official reference with a different one.
    existing = SalesInvoice.objects.filter(order=order).first()
    if existing:
        if not isinstance(existing.snapshot, dict):
            raise ValueError("Existing invoice record requires review.")
        if existing.snapshot.get("source") == "external":
            existing = require_external_invoice(order)
            saved_ewaybill = existing.snapshot.get("ewaybill_number") or ""
            if (number and number != existing.number) or (
                ewaybill and saved_ewaybill and ewaybill != saved_ewaybill
            ):
                raise ValueError("Document references conflict with the recorded invoice.")
            number, ewaybill = _optional_references(existing.number, ewaybill or saved_ewaybill)
        else:
            # The old website-issued invoice is a separate accounting record.
            # Ask accounts to reconcile it rather than creating a second reference.
            raise ValueError("An existing website invoice requires accounts review.")

    confirmation = {
        "version": 1,
        "confirmed": True,
        "confirmed_by": staff.pk,
        "confirmed_at": timezone.now().isoformat(),
        "fingerprint": _order_fingerprint(order, payment),
        "invoice_number": number,
        "ewaybill_number": ewaybill,
    }
    order.package_details = {**order.package_details, DOCUMENT_KEY: confirmation}
    return confirmation


def clear_shipping_documents(order):
    if isinstance(order.package_details, dict):
        package = dict(order.package_details)
        package.pop(DOCUMENT_KEY, None)
        order.package_details = package


def require_shipping_documents(order):
    """Check the stored confirmation, not the presence of an uploaded PDF."""
    if not external_mode():
        raise ValueError("External billing mode is not enabled.")
    payment = actual_payment(order)
    package = order.package_details
    confirmation = package.get(DOCUMENT_KEY) if isinstance(package, dict) else None
    if (
        not isinstance(confirmation, dict)
        or confirmation.get("version") != 1
        or confirmation.get("confirmed") is not True
        or not confirmation.get("confirmed_by")
        or not confirmation.get("confirmed_at")
        or confirmation.get("fingerprint") != _order_fingerprint(order, payment)
    ):
        raise ValueError("Review fulfillment and confirm required documents before shipment.")
    number, ewaybill = _optional_references(
        confirmation.get("invoice_number", ""), confirmation.get("ewaybill_number", "")
    )
    return {"invoice_number": number, "ewaybill_number": ewaybill}
