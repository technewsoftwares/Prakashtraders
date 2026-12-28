"""Admin registration and private download of invoices issued outside the website."""
import base64
import binascii
import hashlib
import re
from collections.abc import Mapping

from django.db import IntegrityError, transaction
from django.http import HttpResponse
from django.utils import timezone

from accounts.permissions import IsAdministrator, IsCustomerOrAdministrator
from rest_framework.decorators import api_view, authentication_classes, permission_classes, parser_classes
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.response import Response
from rest_framework_simplejwt.authentication import JWTAuthentication

from .models import Order, SalesInvoice, ShiprocketShipment
from .external_billing import (
    actual_payment,
    MAX_PDF_BYTES,
    external_mode,
    invoice_number,
    invoice_total,
    verify_invoice_pdf,
)


def private(response):
    response["Cache-Control"] = "private, no-store"
    response["X-Content-Type-Options"] = "nosniff"
    return response


def visible_order(request, order_id):
    orders = Order.objects.filter(order_id=order_id, is_test_order=False)
    if not request.user.is_staff:
        orders = orders.filter(user_id=request.user.pk)
    return orders.first()


def stored_document(invoice):
    snapshot = invoice.snapshot
    if not isinstance(snapshot, dict) or snapshot.get("verified") is not True:
        raise ValueError("Unverified invoice")
    encoded = snapshot.get("pdf_base64")
    digest = snapshot.get("pdf_sha256")
    if not isinstance(encoded, str) or len(encoded) > 7_000_000 or not isinstance(digest, str):
        raise ValueError("Missing finalized PDF")
    try:
        pdf = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error) as exc:
        raise ValueError("Invalid PDF encoding") from exc
    if not pdf.startswith(b"%PDF-") or hashlib.sha256(pdf).hexdigest() != digest:
        raise ValueError("Invalid PDF integrity")
    return pdf


@api_view(["POST"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsAdministrator])
@parser_classes([MultiPartParser, FormParser, JSONParser])
def invoice_issue(request, order_id):
    """Record an externally issued invoice; never create a tax invoice here."""
    if not external_mode():
        return private(Response({"error": "External billing mode is not enabled."}, status=409))
    if not isinstance(request.data, Mapping):
        return private(Response({"error": "Invalid invoice data."}, status=400))
    confirmation = request.data.get("confirm")
    if confirmation is not True and confirmation != "true":
        return private(Response({"error": "Explicit invoice verification required."}, status=400))
    try:
        number = invoice_number(request.data.get("invoice_number"))
        amount = invoice_total(request.data.get("invoice_total"))
        uploaded = request.FILES.get("invoice_pdf")
        if uploaded is None or uploaded.size > MAX_PDF_BYTES:
            raise ValueError("Upload the actual invoice PDF (maximum 4 MB).")
        pdf = verify_invoice_pdf(base64.b64encode(uploaded.read(MAX_PDF_BYTES + 1)).decode("ascii"))
        digest = hashlib.sha256(pdf).hexdigest()
        ewaybill = request.data.get("ewaybill_number", "")
        if not isinstance(ewaybill, str) or (ewaybill and not re.fullmatch(r"[0-9]{12}", ewaybill)):
            raise ValueError("Enter a valid e-way bill number if required.")
        with transaction.atomic():
            order = Order.objects.select_for_update().get(order_id=order_id, is_test_order=False)
            payment = actual_payment(order)
            if amount != order.total_amount:
                raise ValueError("Issued invoice total must match the verified paid amount.")
            existing = SalesInvoice.objects.filter(order=order).first()
            if existing:
                snapshot = existing.snapshot
                if (isinstance(snapshot, dict) and snapshot.get("source") == "external"
                        and existing.number == number and snapshot.get("pdf_sha256") == digest
                        and snapshot.get("ewaybill_number", "") == ewaybill
                        and snapshot.get("payment_id") == str(payment.transaction_id)):
                    return private(Response({"success": True, "invoice_number": number, "order_id": order_id}))
                raise ValueError("An invoice already exists; reconcile with accounts before changing it.")
            if ShiprocketShipment.objects.filter(order=order).exists():
                raise ValueError("Shipment already exists; reconcile invoice with accounts first.")
            if order.fulfillment_approved:
                raise ValueError("Revoke fulfillment approval before recording its external invoice.")
            SalesInvoice.objects.create(order=order, number=number, snapshot={
                "version": 1,
                "source": "external",
                "verified": True,
                "admin_attested": True,
                "reviewed_by": request.user.pk,
                "recorded_at": timezone.now().isoformat(),
                "number": number,
                "order_id": order.order_id,
                "payment_id": str(payment.transaction_id),
                "total": str(amount),
                "ewaybill_number": ewaybill,
                "pdf_base64": base64.b64encode(pdf).decode("ascii"),
                "pdf_sha256": digest,
            })
    except Order.DoesNotExist:
        return private(Response({"error": "Order not found."}, status=404))
    except IntegrityError:
        return private(Response({"error": "Invoice number already recorded; reconcile with accounts."}, status=409))
    except ValueError as error:
        return private(Response({"error": str(error)}, status=409))
    return private(Response({"success": True, "invoice_number": number, "order_id": order_id}))


@api_view(["GET"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsCustomerOrAdministrator])
def invoice_download(request, order_id):
    order = visible_order(request, order_id)
    if order is None:
        return private(Response({"error": "Invoice not found"}, status=404))
    invoice = SalesInvoice.objects.filter(order=order).first()
    if invoice is None:
        return private(Response({"error": "Invoice not found"}, status=404))
    try:
        pdf = stored_document(invoice)
    except ValueError:
        return private(Response({"error": "Finalized invoice unavailable"}, status=409))
    filename = re.sub(r"[^A-Za-z0-9_-]", "-", invoice.number) + ".pdf"
    response = HttpResponse(pdf, content_type="application/pdf")
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    return private(response)
