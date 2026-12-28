"""External invoice records; the website does not issue GST invoices in this mode."""
import base64
import binascii
import hashlib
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
