import os
import hmac
import logging

from decimal import Decimal, InvalidOperation
from urllib.parse import quote

import requests

from django.conf import settings
from django.db import transaction as db_transaction

from accounts.permissions import IsAdministrator

from rest_framework import serializers
from rest_framework.decorators import (
    api_view,
    authentication_classes,
    permission_classes,
)
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework_simplejwt.authentication import (
    JWTAuthentication,
)

from .models import (
    Order,
    Transaction,
    ShiprocketShipment,
    OrderTracking,
)

from .external_billing import (
    record_shipping_documents,
    clear_shipping_documents,
    require_shipping_documents,
)

from .shiprocket import (
    prepare_shiprocket_order,
    create_shiprocket_order,
    check_serviceability,
    assign_shiprocket_awb,
    generate_shiprocket_label,
    schedule_shiprocket_pickup,
    generate_shiprocket_manifest,
    track_shiprocket_shipment,
    cancel_shiprocket_shipment,
    cancel_shiprocket_order,
)


logger = logging.getLogger(__name__)


# ==========================================
# INPUT VALIDATION
# ==========================================

class ShipmentInputSerializer(serializers.Serializer):

    weight = serializers.DecimalField(
        max_digits=10,
        decimal_places=3,
        min_value=Decimal("0.001")
    )

    length = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        min_value=Decimal("0.01")
    )

    breadth = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        min_value=Decimal("0.01")
    )

    height = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        min_value=Decimal("0.01")
    )

    confirm = serializers.BooleanField(
        default=False
    )

    courier_id = serializers.CharField(required=False, max_length=20)
    expected_courier_charge = serializers.DecimalField(
        required=False, max_digits=10, decimal_places=2,
        min_value=Decimal("0.00")
    )


# ==========================================
# MERCHANT COURIER CHARGE VALIDATION
# ==========================================

def get_merchant_courier_charge(courier):

    try:

        charge = Decimal(
            str(courier["shipping_charge"])
        )

        if not charge.is_finite() or charge < 0:

            raise ValueError(
                "Invalid merchant courier charge."
            )

        return charge.quantize(
            Decimal("0.01")
        )

    except (
        KeyError,
        TypeError,
        ValueError,
        InvalidOperation,
    ):

        raise ValueError(
            "Invalid merchant courier charge."
        )


# ==========================================
# SHIPMENT RESPONSE
# ==========================================

def shipment_data(shipment):

    order = shipment.order

    return {

        "order_id": order.order_id,

        "shiprocket_order_id": shipment.shiprocket_order_id,

        "shipment_id": shipment.shipment_id,

        "awb_code": shipment.awb_code,

        "courier_id": shipment.courier_id,

        "courier_name": shipment.courier_name,

        "shipping_status": shipment.shipping_status,

        # Existing shipment charge field

        "shipping_charge": str(
            shipment.shipping_charge
        ),

        # Customer delivery charge

        "customer_shipping_charge": str(
            order.shipping_charge
        ),

        # Actual courier quotation saved at AWB assignment

        "merchant_courier_charge": (

            str(shipment.shipping_charge)

            if shipment.awb_code

            else None

        ),

        "free_delivery": (
            order.shipping_charge == Decimal("0.00")
        ),

        "weight": shipment.weight,

        "length": shipment.length,

        "breadth": shipment.breadth,

        "height": shipment.height,

        "tracking_url": shipment.tracking_url,

        "label_url": shipment.label_url,

        "invoice_url": shipment.invoice_url,

        "pickup_scheduled": shipment.pickup_scheduled,

    }


# ==========================================
# LIVE SHIPMENT CONFIGURATION
# ==========================================

def live_enabled():

    return os.getenv(

        "SHIPROCKET_LIVE_ENABLED",

        "false"

    ).strip().lower() == "true"


# ==========================================
# PAYMENT VALIDATION
# ==========================================

def payment_is_valid(order, require_approval=True):

    return (

        order.status == "PAID"

        and not order.is_test_order

        and (
            order.fulfillment_approved
            or not require_approval
        )

        and not order.tracking_updates.filter(
            status="CANCELLED"
        ).exists()

        and order.total_amount >= Decimal("1.00")

        and order.product_subtotal is not None

        and order.product_subtotal >= Decimal("1.00")

        # Historical protected test orders

        and order.order_id not in {

            "ORD_41c1592ccb",

            "ORD_68832c36c0",

            "ORD_19115642da",

            "ORD_1a64c24441",

            "ORD_518dc9fee3",

            "ORD_9693a183b7",

            "ORD_97da4b1e93",

            "ORD_e33ccb650c",

        }

        and Transaction.objects.filter(

            order=order,

            status="PAID",

            amount=order.total_amount,

        ).exclude(

            transaction_id=""

        ).exists()

    )


# ==========================================
# VERIFY SAVED CHECKOUT PACKAGE
# ==========================================

def validate_saved_package(order, data, *, require_courier=True):

    if not isinstance(order.package_details, dict):

        raise ValueError(
            "Missing checkout package."
        )

    if require_courier and (
        not order.selected_courier_id
        or not order.selected_courier_name
    ):
        raise ValueError("Administrator courier selection required.")

    # ======================================
    # VERIFY CUSTOMER ORDER TOTAL
    # ======================================

    try:

        product_subtotal = Decimal(
            str(order.product_subtotal)
        )

        customer_shipping_charge = Decimal(
            str(order.shipping_charge)
        )

        total_amount = Decimal(
            str(order.total_amount)
        )

    except (
        InvalidOperation,
        TypeError,
        ValueError,
    ):

        raise ValueError(
            "Invalid saved order totals."
        )

    if (

        not product_subtotal.is_finite()

        or not customer_shipping_charge.is_finite()

        or not total_amount.is_finite()

        or product_subtotal <= 0

        or customer_shipping_charge < 0

        or product_subtotal + customer_shipping_charge
        != total_amount

    ):

        raise ValueError(
            "Invalid saved order totals."
        )

    # Historical orders retain their original delivery charges.
    # New free-delivery orders have a zero customer charge.

    if order.tracking_updates.filter(

        status__in=[

            "CANCELLED",

            "SHIPPED",

            "OUT_FOR_DELIVERY",

            "DELIVERED",

        ]

    ).exists():

        raise ValueError(

            "Order is cancelled or already dispatched."

        )

    # ======================================
    # VERIFY PACKAGE MEASUREMENTS
    # ======================================

    for key in (
        "weight",
        "length",
        "breadth",
        "height",
    ):

        try:

            saved = Decimal(
                str(order.package_details[key])
            )

            supplied = Decimal(
                str(data[key])
            )

        except (
            KeyError,
            TypeError,
            ValueError,
            InvalidOperation,
        ):

            raise ValueError(

                "Missing or invalid checkout package."

            )

        if (

            not saved.is_finite()

            or not supplied.is_finite()

            or saved <= 0

            or supplied != saved

        ):

            raise ValueError(

                "Package must match the saved checkout measurements."

            )


# ==========================================
# VERIFY NO CASHFREE REFUNDS
# ==========================================

def verify_no_refunds(order):

    try:

        response = requests.get(

            "https://api.cashfree.com/pg/orders/"

            + quote(
                order.cashfree_order_id,
                safe=""
            )

            + "/refunds",

            headers={

                "x-client-id": settings.CASHFREE_CLIENT_ID,

                "x-client-secret": settings.CASHFREE_CLIENT_SECRET,

                "x-api-version": "2023-08-01",

            },

            timeout=15,

            allow_redirects=False,

        )

        if response.status_code != 200:

            raise RuntimeError(

                "Cashfree refund verification unavailable."

            )

        refunds = response.json()

        if not isinstance(refunds, list):

            raise RuntimeError(

                "Unexpected Cashfree refund response."

            )

    except (
        requests.RequestException,
        ValueError,
        TypeError,
    ):

        raise RuntimeError(

            "Cashfree refund verification unavailable."

        )

    if refunds:

        raise RuntimeError(

            "Refund record exists; manual reconciliation required."

        )


# ==========================================
# VERIFY LIVE CASHFREE PAYMENT
# ==========================================

def verify_live_cashfree_payment(order):

    if str(
        settings.CASHFREE_ENV
    ).strip().upper() != "PRODUCTION":

        raise ValueError(

            "Production Cashfree configuration required."

        )

    if (

        not order.cashfree_order_id

        or not settings.CASHFREE_CLIENT_ID

        or not settings.CASHFREE_CLIENT_SECRET

    ):

        raise ValueError(

            "Missing Cashfree payment reference or configuration."

        )

    transaction = Transaction.objects.filter(

        order=order,

        status="PAID",

        amount=order.total_amount,

    ).first()

    if (

        not transaction

        or not str(
            transaction.transaction_id or ""
        ).strip()

    ):

        raise ValueError(

            "Missing valid payment transaction."

        )

    try:

        response = requests.get(

            "https://api.cashfree.com/pg/orders/"

            + quote(
                order.cashfree_order_id,
                safe=""
            )

            + "/payments",

            headers={

                "x-client-id": settings.CASHFREE_CLIENT_ID,

                "x-client-secret": settings.CASHFREE_CLIENT_SECRET,

                "x-api-version": "2023-08-01",

            },

            timeout=15,

            allow_redirects=False,

        )

        if response.status_code != 200:

            raise RuntimeError(

                "Cashfree verification unavailable."

            )

        payments = response.json()

        if not isinstance(payments, list):

            raise RuntimeError(

                "Unexpected Cashfree response."

            )

        for payment in payments:

            if not isinstance(payment, dict):

                continue

            if (

                str(payment.get("cf_payment_id"))
                == transaction.transaction_id

                and payment.get("payment_status")
                == "SUCCESS"

                and payment.get("payment_currency")
                == "INR"

                and payment.get("order_id")
                == order.cashfree_order_id

                and Decimal(
                    str(payment.get("payment_amount"))
                ) == order.total_amount

            ):

                verify_no_refunds(order)

                return

    except (
        requests.RequestException,
        InvalidOperation,
        TypeError,
        ValueError,
    ):

        raise RuntimeError(

            "Cashfree verification unavailable."

        )

    raise ValueError(

        "Cashfree did not confirm the saved payment."

    )


# ==========================================
# ADMIN COURIER QUOTATION AND SELECTION
# ==========================================

def normalize_courier_id(value):
    if type(value) not in (str, int):
        raise ValueError("Valid courier ID required.")
    value = str(value)
    if not value.isascii() or not value.isdigit() or len(value) > 20 or int(value) <= 0:
        raise ValueError("Valid courier ID required.")
    return str(int(value))


def get_order_couriers(order, package):
    """Use the saved checkout package; never trust a customer or admin price."""
    validate_saved_package(order, package, require_courier=False)
    result = check_serviceability(
        delivery_pincode=order.pincode,
        weight=float(package["weight"]),
        length=float(package["length"]),
        breadth=float(package["breadth"]),
        height=float(package["height"]),
        cod=0,
    )

    if not isinstance(result, dict) or not isinstance(result.get("available_couriers"), list):
        raise RuntimeError("Invalid courier quotation response.")
    if result.get("serviceable") is not True:
        return []

    couriers = []
    for item in result["available_couriers"]:
        if not isinstance(item, dict):
            continue
        try:
            courier_id = normalize_courier_id(item.get("courier_id"))
            name = item.get("courier_name")
            if not isinstance(name, str) or not name.strip() or len(name.strip()) > 150:
                continue
            charge = get_merchant_courier_charge(item)
            if charge > Decimal("99999999.99"):
                continue
        except ValueError:
            continue
        couriers.append({
            "courier_id": courier_id,
            "courier_name": name.strip(),
            "shipping_charge": str(charge),
            "estimated_delivery_days": item.get("estimated_delivery_days"),
            "estimated_delivery_date": item.get("estimated_delivery_date"),
        })
    # Sort by verified merchant rates; conflicting duplicate IDs are
    # ambiguous and must not be used for booking.
    counts = {}
    for courier in couriers:
        key = courier["courier_id"]
        counts[key] = counts.get(key, 0) + 1
    couriers = [c for c in couriers if counts[c["courier_id"]] == 1]
    return sorted(couriers, key=lambda c: Decimal(c["shipping_charge"]))


def select_quoted_courier(couriers, requested_id):
    courier_id = normalize_courier_id(requested_id)
    selected = next(
        (c for c in couriers if c["courier_id"] == courier_id), None
    )
    if selected is None:
        raise ValueError("Selected courier is no longer available. Refresh courier rates.")
    return selected


def require_confirmed_rate(selected, expected):
    # An expected rate is a confirmation, never a source of shipping cost.
    try:
        confirmed = Decimal(str(expected))
        charge = get_merchant_courier_charge(selected)
        if not confirmed.is_finite() or confirmed < 0:
            raise ValueError()
    except (InvalidOperation, TypeError, ValueError):
        raise ValueError("Confirm the displayed merchant courier rate.")
    if confirmed != charge:
        raise ValueError("Merchant courier rate changed. Refresh rates and confirm again.")
    return charge


# ==========================================
# FULFILLMENT APPROVAL
# ==========================================

@api_view(["POST"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsAdministrator])
def fulfillment_review(request, order_id):

    action = request.data.get("action")

    if action not in (

        "quote_couriers",

        "approve",

        "revoke",

        "mark_test",
        "archive_test",
        "restore_test",

    ):

        return Response({

            "error": "Invalid fulfillment action."

        }, status=400)

    if action != "quote_couriers" and request.data.get("confirm") is not True:

        return Response({

            "error": "Explicit confirmation required."

        }, status=400)

    try:

        with db_transaction.atomic():

            order = Order.objects.select_for_update().get(

                order_id=order_id

            )

            if ShiprocketShipment.objects.filter(

                order=order

            ).exists():

                return Response({

                    "error": (

                        "Shipment exists; reconcile it "

                        "before changing approval."

                    )

                }, status=409)

            if action in ("archive_test", "restore_test"):
                if order.is_test_order is not True or order.fulfillment_approved:
                    return Response({
                        "error": "Only blocked test orders can be removed or restored."
                    }, status=409)
                if order.package_details is not None and not isinstance(order.package_details, dict):
                    return Response({"error": "Invalid package details."}, status=409)

                # Only change dashboard visibility. Preserve measurements and documents.
                details = dict(order.package_details or {})
                archived = action == "archive_test"
                if archived:
                    details["_test_review_archived"] = True
                else:
                    details.pop("_test_review_archived", None)
                order.package_details = details
                order.save(update_fields=["package_details"])
                logger.info("Fulfillment action=%s order=%s staff=%s",
                            action, order_id, request.user.pk)
                return Response({"success": True, "order_id": order.order_id,
                                 "archived": archived})

            if action == "quote_couriers":
                if not payment_is_valid(order, require_approval=False):
                    return Response({
                        "error": "Order is unpaid, invalid or a test order."
                    }, status=400)

                couriers = get_order_couriers(order, order.package_details)
                return Response({
                    "success": True,
                    "order_id": order.order_id,
                    "serviceable": bool(couriers),
                    "available_couriers": couriers,
                    "couriers": couriers,
                    "customer_shipping_charge": str(order.shipping_charge),
                    "free_delivery": order.shipping_charge == Decimal("0.00"),
                    "selected_courier_id": order.selected_courier_id,
                })

            if action == "approve":

                if not payment_is_valid(

                    order,

                    require_approval=False,

                ):

                    return Response({

                        "error": (

                            "Order is unpaid, invalid or a test order."

                        )

                    }, status=400)

                if order.fulfillment_approved:
                    return Response({
                        "error": "Revoke existing approval before changing courier."
                    }, status=409)

                couriers = get_order_couriers(order, order.package_details)
                selected = select_quoted_courier(
                    couriers, request.data.get("courier_id")
                )
                require_confirmed_rate(
                    selected, request.data.get("expected_courier_charge")
                )

                # Persist only the freshly verified provider ID/name.
                # This must happen BEFORE the document fingerprint is made.
                order.selected_courier_id = selected["courier_id"]
                order.selected_courier_name = selected["courier_name"]
                validate_saved_package(order, order.package_details)

                # Save only when the entire approval succeeds.
                record_shipping_documents(order, request.user, request.data)

                prepare_shiprocket_order(

                    order=order,

                    **{

                        key: Decimal(
                            str(order.package_details[key])
                        )

                        for key in (

                            "weight",

                            "length",

                            "breadth",

                            "height",

                        )

                    }

                )

                verify_live_cashfree_payment(order)

                order.fulfillment_approved = True

            else:

                order.fulfillment_approved = False
                clear_shipping_documents(order)
                order.selected_courier_id = ""
                order.selected_courier_name = ""

                if action == "mark_test":

                    order.is_test_order = True

            order.save(

                update_fields=[

                    "is_test_order",

                    "fulfillment_approved",

                    "package_details",
                    "selected_courier_id",
                    "selected_courier_name",

                ]

            )

            logger.info(

                "Fulfillment action=%s order=%s staff=%s",

                action,

                order_id,

                request.user.pk,

            )

            return Response({

                "success": True,

                "is_test_order": order.is_test_order,

                "fulfillment_approved": order.fulfillment_approved,
                "selected_courier_id": order.selected_courier_id,
                "selected_courier_name": order.selected_courier_name,

            })

    except Order.DoesNotExist:

        return Response({

            "error": "Order not found."

        }, status=404)

    except ValueError as error:

        return Response({

            "error": str(error)

        }, status=400)

    except RuntimeError as error:

        return Response({

            "error": str(error)

        }, status=503)


# ==========================================
# PREVIEW AND CREATE SHIPMENT
# ==========================================

@api_view(["POST"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsAdministrator])
def create_shipment(request, order_id):

    serializer = ShipmentInputSerializer(

        data=request.data

    )

    serializer.is_valid(
        raise_exception=True
    )

    data = serializer.validated_data

    try:

        order = Order.objects.get(

            order_id=order_id

        )

    except Order.DoesNotExist:

        return Response({

            "error": "Order not found."

        }, status=404)

    if not payment_is_valid(order):

        return Response({

            "error": (

                "Order is unpaid, invalid or a test order."

            )

        }, status=400)

    # ======================================
    # LIVE SHIPMENT SAFETY
    # ======================================

    if data["confirm"] and not live_enabled():

        return Response({

            "error": "Live shipment creation is disabled."

        }, status=403)

    try:

        validate_saved_package(
            order,
            data
        )

        if ShiprocketShipment.objects.filter(

            order=order

        ).exists():

            return Response({

                "error": "Shipment record already exists."

            }, status=409)

        # ==================================
        # PREPARE SHIPMENT PAYLOAD
        # ==================================

        payload = prepare_shiprocket_order(

            order=order,

            weight=data["weight"],

            length=data["length"],

            breadth=data["breadth"],

            height=data["height"],

        )

        # ==================================
        # ACTUAL COURIER SERVICEABILITY
        # ==================================

        couriers = get_order_couriers(order, data)
        selected = select_quoted_courier(couriers, order.selected_courier_id)
        merchant_courier_charge = get_merchant_courier_charge(selected)

        # ==================================
        # SHIPMENT PREVIEW ONLY
        # ==================================

        if not data["confirm"]:

            verify_live_cashfree_payment(order)

            return Response({

                "success": True,

                "preview": True,

                "order_id": order.order_id,

                "total_amount": str(
                    order.total_amount
                ),

                "product_subtotal": str(
                    order.product_subtotal
                ),

                # Amount paid by customer for delivery

                "customer_shipping_charge": str(
                    order.shipping_charge
                ),

                # Current estimated merchant courier cost

                "merchant_courier_charge": str(
                    merchant_courier_charge
                ),

                "free_delivery": (

                    order.shipping_charge
                    == Decimal("0.00")

                ),

                "package": {

                    key: data[key]

                    for key in [

                        "weight",

                        "length",

                        "breadth",

                        "height",

                    ]

                },

                "couriers": [selected],
                "selected_courier_id": order.selected_courier_id,
                "selected_courier_name": order.selected_courier_name,

            })

        if not live_enabled():

            return Response({

                "error": "Live shipment creation is disabled."

            }, status=403)

        # ==================================
        # PREVENT DUPLICATE SHIPMENTS
        # ==================================

        with db_transaction.atomic():

            order = Order.objects.select_for_update().get(

                order_id=order_id

            )

            if not payment_is_valid(order):

                return Response({

                    "error": "Payment is no longer eligible."

                }, status=400)

            validate_saved_package(
                order,
                data
            )

            if normalize_courier_id(data.get("courier_id")) != order.selected_courier_id:
                raise ValueError("Courier changed. Preview the shipment again.")
            selected = select_quoted_courier(
                get_order_couriers(order, data), order.selected_courier_id
            )
            require_confirmed_rate(selected, data.get("expected_courier_charge"))
            verify_live_cashfree_payment(order)

            payload = prepare_shiprocket_order(

                order=order,

                weight=data["weight"],

                length=data["length"],

                breadth=data["breadth"],

                height=data["height"],

            )

            shipment, created = (

                ShiprocketShipment.objects.get_or_create(

                    order=order,

                    defaults={

                        "weight": data["weight"],

                        "length": data["length"],

                        "breadth": data["breadth"],

                        "height": data["height"],

                        "shipping_status": "CREATING",

                        "courier_id": order.selected_courier_id,

                        "courier_name": order.selected_courier_name,

                    }

                )

            )

            if not created:

                return Response({

                    "error": (

                        "Shipment record already exists. "

                        "Check its status before retrying."

                    ),

                    "shipment": shipment_data(shipment),

                }, status=409)

        # ==================================
        # CREATE EXTERNAL SHIPROCKET ORDER
        # ==================================

        try:

            result = create_shiprocket_order(
                payload
            )

            shipment.shiprocket_order_id = str(
                result["order_id"]
            )

            shipment.shipment_id = str(
                result["shipment_id"]
            )

            shipment.shipping_status = "CREATED"

            shipment.save()

        except Exception:

            shipment.shipping_status = "REVIEW_REQUIRED"

            shipment.save(

                update_fields=[
                    "shipping_status"
                ]

            )

            logger.exception(

                "Shipment creation requires review"

            )

            return Response({

                "error": (

                    "Shipment result could not be confirmed. "

                    "Check Shiprocket before retrying."

                )

            }, status=502)

        return Response({

            "success": True,

            "shipment": shipment_data(shipment),

        }, status=201)

    except ValueError as error:

        return Response({

            "error": str(error)

        }, status=400)

    except RuntimeError as error:

        return Response({

            "error": str(error)

        }, status=503)

    except Exception:

        logger.exception(
            "Shipment preparation failed"
        )

        return Response({

            "error": "Unable to prepare shipment."

        }, status=500)


# ==========================================
# LIST ALL SHIPMENTS
# ==========================================

@api_view(["GET"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsAdministrator])
def list_shipments(request):

    shipments = (

        ShiprocketShipment.objects

        .select_related("order")

        .order_by("-created_at")

    )

    return Response([

        shipment_data(shipment)

        for shipment in shipments

    ])


# ==========================================
# SHIPMENT DETAILS
# ==========================================

@api_view(["GET"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsAdministrator])
def shipment_details(request, order_id):

    shipment = (

        ShiprocketShipment.objects

        .filter(order__order_id=order_id)

        .first()

    )

    if not shipment:

        return Response({

            "error": "Shipment not found."

        }, status=404)

    return Response(

        shipment_data(shipment)

    )


# ==========================================
# SHIPMENT MANAGEMENT
# ==========================================

@api_view(["POST"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsAdministrator])
def manage_shipment(request, order_id, action):

    valid_actions = [

        "couriers",

        "assign-awb",

        "label",

        "invoice",

        "pickup",

        "manifest",

        "track",

        "cancel",

    ]

    if action not in valid_actions:

        return Response({

            "error": "Invalid shipment action."

        }, status=400)

    try:

        with db_transaction.atomic():

            shipment = (

                ShiprocketShipment.objects

                .select_for_update()

                .select_related("order")

                .get(order__order_id=order_id)

            )

            if not shipment.shipment_id:

                return Response({

                    "error": "Shipment ID is unavailable."

                }, status=400)

            # ==================================
            # READ-ONLY COURIER QUOTATION
            # ==================================

            if action == "couriers":

                package = {
                    key: getattr(shipment, key)
                    for key in ("weight", "length", "breadth", "height")
                }
                available = get_order_couriers(shipment.order, package)
                result = {
                    "serviceable": bool(available),
                    "delivery_pincode": shipment.order.pincode,
                    "available_couriers": available,
                }

                # Administrator receives actual courier rates.

                return Response({

                    **result,

                    "customer_shipping_charge": str(

                        shipment.order.shipping_charge

                    ),

                    "free_delivery": (

                        shipment.order.shipping_charge
                        == Decimal("0.00")

                    ),

                })

            # ==================================
            # READ-ONLY SHIPMENT TRACKING
            # ==================================

            if action == "track":

                if not shipment.awb_code:

                    return Response({

                        "error": "AWB has not been assigned."

                    }, status=400)

                result = track_shiprocket_shipment(

                    shipment.awb_code

                )

                return Response(result)

            # ==================================
            # LIVE OPERATIONS PROTECTION
            # ==================================

            if not live_enabled():

                return Response({

                    "error": "Live shipment operations are disabled."

                }, status=403)

            if request.data.get("confirm") is not True:

                return Response({

                    "error": "Explicit confirmation is required."

                }, status=400)

            if shipment.shipping_status in [

                "CANCELLED",

                "CANCELLATION_REQUESTED",

                "DELIVERED",

                "REVIEW_REQUIRED",

            ]:

                return Response({

                    "error": "Shipment requires review or is closed."

                }, status=409)

            if (

                action != "cancel"

                and not payment_is_valid(
                    shipment.order
                )

            ):

                return Response({

                    "error": "Order payment is not eligible."

                }, status=400)

            # ==================================
            # REVERIFY PAYMENT AND PACKAGE
            # ==================================

            if action in (
                "assign-awb",
                "pickup",
            ):

                try:

                    validate_saved_package(

                        shipment.order,

                        {

                            key: getattr(shipment, key)

                            for key in (

                                "weight",

                                "length",

                                "breadth",

                                "height",

                            )

                        }

                    )

                    require_shipping_documents(shipment.order)

                    verify_live_cashfree_payment(
                        shipment.order
                    )

                except ValueError as error:

                    return Response({

                        "error": str(error)

                    }, status=400)

                except RuntimeError as error:

                    return Response({

                        "error": str(error)

                    }, status=503)

            # ==================================
            # ASSIGN AIRWAY BILL
            # ==================================

            if action == "assign-awb":

                if shipment.awb_code:

                    return Response({

                        "error": "AWB already assigned."

                    }, status=409)

                courier_id = str(

                    request.data.get(
                        "courier_id",
                        ""
                    )

                )

                if courier_id != shipment.order.selected_courier_id:

                    return Response({

                        "error": "Use the administrator-approved courier."

                    }, status=400)

                if not courier_id.isdigit():

                    return Response({

                        "error": "Valid courier ID required."

                    }, status=400)

                # ==================================
                # VERIFY CURRENT COURIER RATE
                # ==================================

                try:
                    package = {
                        key: getattr(shipment, key)
                        for key in ("weight", "length", "breadth", "height")
                    }
                    selected = select_quoted_courier(
                        get_order_couriers(shipment.order, package), courier_id
                    )
                    merchant_courier_charge = require_confirmed_rate(
                        selected, request.data.get("expected_courier_charge")
                    )
                except ValueError as error:
                    return Response({"error": str(error)}, status=400)
                except RuntimeError as error:
                    return Response({"error": str(error)}, status=503)

                # ==================================
                # ASSIGN AWB
                # ==================================

                result = assign_shiprocket_awb(

                    shipment.shipment_id,

                    courier_id,

                )

                awb_data = result.get(

                    "response",

                    {}

                ).get(

                    "data",

                    {}

                )

                awb_code = awb_data.get("awb_code")

                if not awb_code:

                    raise RuntimeError(

                        "AWB assignment could not be confirmed."

                    )

                shipment.awb_code = str(awb_code)

                shipment.courier_id = courier_id

                shipment.courier_name = selected[
                    "courier_name"
                ]

                # ==================================
                # MERCHANT PAYS SHIPROCKET CHARGE
                # ==================================

                shipment.shipping_charge = (
                    merchant_courier_charge
                )

                # Do not modify Order.shipping_charge.
                # Do not modify Order.total_amount.
                # Do not modify the Cashfree transaction.

                shipment.shipping_status = "AWB_ASSIGNED"

            # ==================================
            # GENERATE SHIPPING LABEL
            # ==================================

            elif action == "label":

                if not shipment.awb_code:

                    return Response({

                        "error": "Assign AWB first."

                    }, status=400)

                result = generate_shiprocket_label(

                    shipment.shipment_id

                )

                label_url = result.get("label_url")

                if not label_url:

                    raise RuntimeError(

                        "Label generation was not confirmed."

                    )

                shipment.label_url = label_url

            # ==================================
            # INVOICE SAFETY
            # ==================================

            elif action == "invoice":

                return Response({

                    "error": (

                        "Prakash Traders issues invoices separately. "

                        "Do not generate a duplicate invoice here."

                    )

                }, status=400)

            # ==================================
            # SCHEDULE PICKUP
            # ==================================

            elif action == "pickup":

                if shipment.order.is_test_order:

                    return Response({

                        "error": "Test orders are protected."

                    }, status=400)

                if not shipment.order.fulfillment_approved:

                    return Response({

                        "error": "Fulfillment approval required."

                    }, status=400)

                if not shipment.awb_code:

                    return Response({

                        "error": "Assign AWB first."

                    }, status=400)

                if shipment.pickup_scheduled:

                    return Response({

                        "error": "Pickup already scheduled."

                    }, status=409)

                if shipment.shipping_status != "AWB_ASSIGNED":

                    return Response({

                        "error": (

                            "Shipment must be in AWB_ASSIGNED "

                            "status before scheduling pickup."

                        )

                    }, status=409)

                latest_tracking = (

                    shipment.order.tracking_updates

                    .order_by("-created_at", "-pk")

                    .first()

                )

                if (

                    latest_tracking

                    and latest_tracking.status in (

                        "SHIPPED",

                        "OUT_FOR_DELIVERY",

                        "DELIVERED",

                        "CANCELLED",

                    )

                ):

                    return Response({

                        "error": (

                            "Order tracking status does not "

                            "permit pickup scheduling."

                        )

                    }, status=409)

                result = schedule_shiprocket_pickup(

                    shipment.shipment_id

                )

                if (

                    not isinstance(result, dict)

                    or str(result.get("pickup_status"))
                    != "1"

                ):

                    raise RuntimeError(

                        "Pickup scheduling was not confirmed."

                    )

                shipment.pickup_scheduled = True

                shipment.shipping_status = (
                    "PICKUP_SCHEDULED"
                )

            # ==================================
            # GENERATE MANIFEST
            # ==================================

            elif action == "manifest":

                if not shipment.pickup_scheduled:

                    return Response({

                        "error": "Schedule pickup first."

                    }, status=400)

                result = generate_shiprocket_manifest(

                    shipment.shipment_id

                )

                if not result.get("manifest_url"):

                    raise RuntimeError(

                        "Manifest generation was not confirmed."

                    )

            # ==================================
            # CANCEL SHIPMENT
            # ==================================

            elif action == "cancel":

                if shipment.pickup_scheduled:

                    return Response({

                        "error": (

                            "Review pickup status in Shiprocket "

                            "before cancelling."

                        )

                    }, status=409)

                if shipment.awb_code:

                    result = cancel_shiprocket_shipment(

                        shipment.awb_code

                    )

                else:

                    result = cancel_shiprocket_order(

                        shipment.shiprocket_order_id

                    )

                shipment.shipping_status = (

                    "CANCELLATION_REQUESTED"

                )

            shipment.save()

            return Response({

                "success": True,

                "shipment": shipment_data(shipment),

                "result": result,

            })

    except ShiprocketShipment.DoesNotExist:

        return Response({

            "error": "Shipment not found."

        }, status=404)

    except Exception:

        logger.exception(

            "Shiprocket management operation failed"

        )

        # Prevent blind retries after uncertain operations

        if action in [

            "assign-awb",

            "pickup",

            "cancel",

        ]:

            ShiprocketShipment.objects.filter(

                order__order_id=order_id

            ).update(

                shipping_status="REVIEW_REQUIRED"

            )

        return Response({

            "error": (

                "Operation could not be confirmed. "

                "Review the Shiprocket dashboard before retrying."

            )

        }, status=502)


# ==========================================
# SHIPMENT TRACKING STATUS MAP
# ==========================================

SHIPMENT_EVENT_MAP = {

    6: (
        "SHIPPED",
        "SHIPPED"
    ),

    18: (
        "IN_TRANSIT",
        "SHIPPED"
    ),

    17: (
        "OUT_FOR_DELIVERY",
        "OUT_FOR_DELIVERY"
    ),

    7: (
        "DELIVERED",
        "DELIVERED"
    ),

    8: (
        "CANCELLED",
        "CANCELLED"
    ),

    45: (
        "CANCELLED",
        "CANCELLED"
    ),

    42: (
        "SHIPPED",
        "SHIPPED"
    ),

}


TRACKING_RANK = {

    "ORDER_PLACED": 0,

    "CONFIRMED": 1,

    "PACKED": 2,

    "SHIPPED": 3,

    "IN_TRANSIT": 4,

    "OUT_FOR_DELIVERY": 5,

    "DELIVERED": 6,

}


# ==========================================
# SHIPROCKET DELIVERY WEBHOOK
# ==========================================

@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def delivery_webhook(request):

    expected_token = os.getenv(

        "SHIPROCKET_WEBHOOK_TOKEN",

        ""

    ).strip()

    supplied_token = request.headers.get(

        "x-api-key",

        ""

    ).strip()

    # ======================================
    # WEBHOOK AUTHENTICATION
    # ======================================

    if not expected_token:

        return Response({

            "error": "Webhook configuration missing"

        }, status=503)

    if (

        not supplied_token

        or not hmac.compare_digest(

            expected_token.encode("utf-8"),

            supplied_token.encode("utf-8"),

        )

    ):

        return Response({

            "error": "Invalid webhook token"

        }, status=403)

    if not isinstance(request.data, dict):

        return Response({

            "error": "Invalid payload"

        }, status=400)

    # ======================================
    # VALIDATE AWB NUMBER
    # ======================================

    awb = str(

        request.data.get("awb")

        or request.data.get("awb_code")

        or ""

    ).strip()

    if not awb:

        return Response({

            "success": True,

            "message": "Webhook connected successfully",

        })

    if len(awb) > 100:

        return Response({

            "error": "Invalid AWB"

        }, status=400)

    # ======================================
    # VERIFY SHIPMENT STATUS
    # ======================================

    code = str(

        request.data.get(
            "shipment_status_id",
            ""
        )

    )

    event = (

        SHIPMENT_EVENT_MAP.get(int(code))

        if (

            code.isascii()

            and code.isdigit()

            and len(code) <= 3

        )

        else None

    )

    if event is None:

        logger.info(

            "Unsupported Shiprocket shipment status; "

            "manual review may be required"

        )

        return Response({

            "success": True,

            "updated": False,

        })

    new_status, timeline_status = event

    # ======================================
    # UPDATE TRACKING SAFELY
    # ======================================

    with db_transaction.atomic():

        matches = list(

            ShiprocketShipment.objects

            .select_for_update()

            .filter(awb_code=awb)[:2]

        )

        if len(matches) != 1:

            logger.warning(

                "Shiprocket webhook AWB missing or ambiguous"

            )

            return Response({

                "success": True,

                "updated": False,

            })

        shipment = matches[0]

        order = Order.objects.select_for_update().get(

            pk=shipment.order_id

        )

        # ==================================
        # PROTECT TEST ORDERS
        # ==================================

        if order.is_test_order:

            logger.warning(

                "Tracking update ignored for protected test order"

            )

            return Response({

                "success": True,

                "updated": False,

            })

        # ==================================
        # PROTECT UNCERTAIN SHIPMENTS
        # ==================================

        if shipment.shipping_status in (

            "REVIEW_REQUIRED",

            "CREATING",

        ):

            logger.warning(

                "Tracking update requires shipment reconciliation"

            )

            return Response({

                "success": True,

                "updated": False,

            })

        latest = (

            order.tracking_updates

            .order_by("-created_at", "-pk")

            .first()

        )

        previous = shipment.shipping_status

        latest_status = (

            latest.status

            if latest

            else ""

        )

        # ==================================
        # PREVENT UPDATES TO CLOSED ORDERS
        # ==================================

        if (

            previous in (
                "DELIVERED",
                "CANCELLED",
            )

            or latest_status in (
                "DELIVERED",
                "CANCELLED",
            )

        ):

            return Response({

                "success": True,

                "updated": False,

            })

        # ==================================
        # CANCELLATION AFTER DISPATCH
        # ==================================

        if (

            new_status == "CANCELLED"

            and max(

                TRACKING_RANK.get(previous, -1),

                TRACKING_RANK.get(latest_status, -1),

            ) >= 3

        ):

            logger.warning(

                "Cancellation after dispatch requires manual review"

            )

            return Response({

                "success": True,

                "updated": False,

            })

        # ==================================
        # PREVENT BACKWARD TRACKING UPDATE
        # ==================================

        if (

            new_status != "CANCELLED"

            and TRACKING_RANK[new_status] < max(

                TRACKING_RANK.get(previous, -1),

                TRACKING_RANK.get(latest_status, -1),

            )

        ):

            return Response({

                "success": True,

                "updated": False,

            })

        # ==================================
        # PREVENT DUPLICATE TRACKING
        # ==================================

        if (

            previous == new_status

            and latest_status == timeline_status

        ):

            return Response({

                "success": True,

                "updated": False,

            })

        shipment.shipping_status = new_status

        shipment.save(

            update_fields=[

                "shipping_status",

                "updated_at",

            ]

        )

        # ==================================
        # CREATE ORDER TRACKING HISTORY
        # ==================================

        if latest_status != timeline_status:

            OrderTracking.objects.create(

                order=order,

                status=timeline_status,

                message=(

                    "Courier update: "

                    + new_status.replace(
                        "_",
                        " "
                    ).title()

                ),

                tracking_number=awb,

                carrier=shipment.courier_name or "",

            )

        # Never modify payment amounts or issue refunds
        # from shipment tracking events.

    return Response({

        "success": True,

        "updated": True,

    })
