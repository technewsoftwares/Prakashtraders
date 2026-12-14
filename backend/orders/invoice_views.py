
import base64
import binascii
import hashlib
import re

from django.http import HttpResponse

from rest_framework.decorators import (
    api_view,
    authentication_classes,
    permission_classes,
)

from rest_framework.permissions import (
    IsAuthenticated,
    IsAdminUser,
)

from rest_framework.response import Response
from rest_framework_simplejwt.authentication import JWTAuthentication

from .models import Order, SalesInvoice
from .billing import require_verified_billing


# ==========================================
# PRIVATE RESPONSE HEADERS
# ==========================================

def private(response):

    response["Cache-Control"] = "private, no-store"

    response["X-Content-Type-Options"] = "nosniff"

    return response


# ==========================================
# AUTHORIZED ORDER ACCESS
# ==========================================

def visible_order(request, order_id):

    orders = Order.objects.filter(
        order_id=order_id,
        is_test_order=False
    )

    if not request.user.is_staff:

        orders = orders.filter(
            user_id=request.user.pk
        )

    return orders.first()


# ==========================================
# STORED INVOICE PDF VALIDATION
# ==========================================

def stored_document(invoice):

    snapshot = invoice.snapshot

    if (
        not isinstance(snapshot, dict)
        or snapshot.get("verified") is not True
    ):
        raise ValueError("Unverified invoice")

    encoded = snapshot.get("pdf_base64")

    digest = snapshot.get("pdf_sha256")

    if (
        not isinstance(encoded, str)
        or len(encoded) > 7_000_000
        or not isinstance(digest, str)
    ):
        raise ValueError("Missing finalized PDF")

    try:

        data = base64.b64decode(
            encoded,
            validate=True
        )

    except (ValueError, binascii.Error) as exc:

        raise ValueError(
            "Invalid PDF encoding"
        ) from exc

    if (
        not data.startswith(b"%PDF-")
        or hashlib.sha256(data).hexdigest() != digest
    ):
        raise ValueError("Invalid PDF integrity")

    return data


# ==========================================
# ADMIN INVOICE ISSUANCE
# ==========================================

@api_view(["POST"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsAdminUser])
def invoice_issue(request, order_id):

    order = visible_order(
        request,
        order_id
    )

    if order is None:

        return private(
            Response(
                {
                    "error": "Order not found"
                },
                status=404
            )
        )

    if request.data.get("confirm") is not True:

        return private(
            Response(
                {
                    "error": "Explicit confirmation required"
                },
                status=400
            )
        )

    if order.status != "PAID":

        return private(
            Response(
                {
                    "error": "Order is not paid"
                },
                status=409
            )
        )

    try:

        require_verified_billing()

    except ValueError:

        return private(
            Response(
                {
                    "error": "Billing configuration is unverified"
                },
                status=409
            )
        )

    # Invoice issuance remains disabled until
    # the verified tax calculation workflow
    # is fully implemented.

    return private(
        Response(
            {
                "error": "Verified issuance workflow is not enabled"
            },
            status=409
        )
    )


# ==========================================
# AUTHORIZED INVOICE PDF DOWNLOAD
# ==========================================

@api_view(["GET"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsAuthenticated])
def invoice_download(request, order_id):

    order = visible_order(
        request,
        order_id
    )

    if order is None:

        return private(
            Response(
                {
                    "error": "Invoice not found"
                },
                status=404
            )
        )

    invoice = SalesInvoice.objects.filter(
        order=order
    ).first()

    if invoice is None:

        return private(
            Response(
                {
                    "error": "Invoice not found"
                },
                status=404
            )
        )

    try:

        data = stored_document(invoice)

    except ValueError:

        return private(
            Response(
                {
                    "error": "Finalized invoice unavailable"
                },
                status=409
            )
        )

    filename = re.sub(
        r"[^A-Za-z0-9_-]",
        "-",
        invoice.number
    ) + ".pdf"

    response = HttpResponse(
        data,
        content_type="application/pdf"
    )

    response["Content-Disposition"] = (
        f'attachment; filename="{filename}"'
    )

    return private(response)
