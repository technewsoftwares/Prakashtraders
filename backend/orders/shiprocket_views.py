from accounts.permissions import IsCustomer, IsAdministrator, IsCustomerOrAdministrator

import os
import hmac
import logging

from decimal import Decimal, InvalidOperation
from urllib.parse import quote
import requests
from django.conf import settings
from django.db import transaction as db_transaction

from rest_framework import serializers
from rest_framework.decorators import (
    api_view,
    authentication_classes,
    permission_classes,
)
from rest_framework.permissions import (
    IsAdminUser,
    AllowAny,
)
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

from .shiprocket import (
    prepare_shiprocket_order,
    create_shiprocket_order,
    check_serviceability,
    assign_shiprocket_awb,
    generate_shiprocket_label,
    generate_shiprocket_invoice,
    schedule_shiprocket_pickup,
    generate_shiprocket_manifest,
    track_shiprocket_shipment,
    cancel_shiprocket_shipment,
    cancel_shiprocket_order,
)

logger = logging.getLogger(__name__)


# =====================================
# INPUT VALIDATION
# =====================================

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


# =====================================
# SHIPMENT RESPONSE
# =====================================

def shipment_data(shipment):

    return {
        "order_id": shipment.order.order_id,
        "shiprocket_order_id": shipment.shiprocket_order_id,
        "shipment_id": shipment.shipment_id,
        "awb_code": shipment.awb_code,
        "courier_id": shipment.courier_id,
        "courier_name": shipment.courier_name,
        "shipping_status": shipment.shipping_status,
        "shipping_charge": str(shipment.shipping_charge),
        "weight": shipment.weight,
        "length": shipment.length,
        "breadth": shipment.breadth,
        "height": shipment.height,
        "tracking_url": shipment.tracking_url,
        "label_url": shipment.label_url,
        "invoice_url": shipment.invoice_url,
        "pickup_scheduled": shipment.pickup_scheduled,
    }


def live_enabled():

    return os.getenv(
        "SHIPROCKET_LIVE_ENABLED", "false"
    ).lower() == "true"


def payment_is_valid(order, require_approval=True):

    return (
        order.status == "PAID"
        and not order.is_test_order
        and (order.fulfillment_approved or not require_approval)
        and not order.tracking_updates.filter(status="CANCELLED").exists()
        and order.total_amount > Decimal("1.00")
        and order.product_subtotal is not None
        and order.product_subtotal > Decimal("1.00")
        and order.order_id not in {
            "ORD_41c1592ccb", "ORD_68832c36c0", "ORD_19115642da",
            "ORD_1a64c24441", "ORD_518dc9fee3", "ORD_9693a183b7",
            "ORD_97da4b1e93", "ORD_e33ccb650c",
        }
        and Transaction.objects.filter(
            order=order,
            status="PAID",
            amount=order.total_amount,
        ).exclude(transaction_id="").exists()
    )


def validate_saved_package(order, data):
    if not isinstance(order.package_details, dict):
        raise ValueError("Missing checkout package.")
    if not order.selected_courier_id or not order.selected_courier_name:
        raise ValueError("Missing customer-selected courier.")
    if (order.product_subtotal is None or order.product_subtotal <= 0
            or order.shipping_charge < 0
            or order.product_subtotal + order.shipping_charge != order.total_amount):
        raise ValueError("Invalid saved order totals.")
    if order.tracking_updates.filter(status__in=["CANCELLED", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED"]).exists():
        raise ValueError("Order is cancelled or already dispatched.")
    for key in ("weight", "length", "breadth", "height"):
        try:
            saved = Decimal(str(order.package_details[key]))
            supplied = Decimal(str(data[key]))
        except (KeyError, TypeError, ValueError, InvalidOperation):
            raise ValueError("Missing or invalid checkout package.")
        if not saved.is_finite() or saved <= 0 or supplied != saved:
            raise ValueError("Package must match the saved checkout measurements.")


def verify_no_refunds(order):
    """Conservative policy: any refund record requires manual reconciliation."""
    try:
        response = requests.get(
            "https://api.cashfree.com/pg/orders/" + quote(order.cashfree_order_id, safe="") + "/refunds",
            headers={"x-client-id": settings.CASHFREE_CLIENT_ID,
                     "x-client-secret": settings.CASHFREE_CLIENT_SECRET,
                     "x-api-version": "2023-08-01"}, timeout=15, allow_redirects=False,
        )
        if response.status_code != 200:
            raise RuntimeError("Cashfree refund verification unavailable.")
        refunds = response.json()
        if not isinstance(refunds, list):
            raise RuntimeError("Unexpected Cashfree refund response.")
    except (requests.RequestException, ValueError, TypeError):
        raise RuntimeError("Cashfree refund verification unavailable.")
    if refunds:
        raise RuntimeError("Refund record exists; manual reconciliation required.")


def verify_live_cashfree_payment(order):
    if str(settings.CASHFREE_ENV).strip().upper() != "PRODUCTION":
        raise ValueError("Production Cashfree configuration required.")
    if not order.cashfree_order_id or not settings.CASHFREE_CLIENT_ID or not settings.CASHFREE_CLIENT_SECRET:
        raise ValueError("Missing Cashfree payment reference or configuration.")
    transaction = Transaction.objects.filter(order=order, status="PAID", amount=order.total_amount).first()
    if not transaction or not transaction.transaction_id.strip():
        raise ValueError("Missing valid payment transaction.")
    try:
        response = requests.get(
            "https://api.cashfree.com/pg/orders/" + quote(order.cashfree_order_id, safe="") + "/payments",
            headers={"x-client-id": settings.CASHFREE_CLIENT_ID,
                     "x-client-secret": settings.CASHFREE_CLIENT_SECRET,
                     "x-api-version": "2023-08-01"}, timeout=15,
            allow_redirects=False,
        )
        if response.status_code != 200:
            raise RuntimeError("Cashfree verification unavailable.")
        payments = response.json()
        if not isinstance(payments, list):
            raise RuntimeError("Unexpected Cashfree response.")
        for payment in payments:
            if not isinstance(payment, dict):
                continue
            if (str(payment.get("cf_payment_id")) == transaction.transaction_id
                    and payment.get("payment_status") == "SUCCESS"
                    and payment.get("payment_currency") == "INR"
                    and payment.get("order_id") == order.cashfree_order_id
                    and Decimal(str(payment.get("payment_amount"))) == order.total_amount):
                verify_no_refunds(order)
                return
    except (requests.RequestException, InvalidOperation, TypeError, ValueError):
        raise RuntimeError("Cashfree verification unavailable.")
    raise ValueError("Cashfree did not confirm the saved payment.")


# =====================================
# PREVIEW AND CREATE SHIPMENT
# =====================================

@api_view(["POST"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsAdministrator])
def fulfillment_review(request, order_id):
    action = request.data.get("action")
    if action not in ("approve", "revoke", "mark_test"):
        return Response({"error": "Invalid fulfillment action."}, status=400)
    if request.data.get("confirm") is not True:
        return Response({"error": "Explicit confirmation required."}, status=400)
    try:
        with db_transaction.atomic():
            order = Order.objects.select_for_update().get(order_id=order_id)
            if ShiprocketShipment.objects.filter(order=order).exists():
                return Response({"error": "Shipment exists; reconcile it before changing approval."}, status=409)
            if action == "approve":
                if not payment_is_valid(order, require_approval=False):
                    return Response({"error": "Order is unpaid, invalid or a test order."}, status=400)
                validate_saved_package(order, order.package_details)
                prepare_shiprocket_order(order=order, **{k: Decimal(str(order.package_details[k])) for k in ("weight", "length", "breadth", "height")})
                verify_live_cashfree_payment(order)
                order.fulfillment_approved = True
            else:
                order.fulfillment_approved = False
                if action == "mark_test":
                    order.is_test_order = True
            order.save(update_fields=["is_test_order", "fulfillment_approved"])
            logger.info("Fulfillment action=%s order=%s staff=%s", action, order_id, request.user.pk)
            return Response({"success": True, "is_test_order": order.is_test_order,
                             "fulfillment_approved": order.fulfillment_approved})
    except Order.DoesNotExist:
        return Response({"error": "Order not found."}, status=404)
    except ValueError as error:
        return Response({"error": str(error)}, status=400)
    except RuntimeError as error:
        return Response({"error": str(error)}, status=503)


@api_view(["POST"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsAdministrator])
def create_shipment(request, order_id):

    serializer = ShipmentInputSerializer(
        data=request.data
    )
    serializer.is_valid(raise_exception=True)

    data = serializer.validated_data

    try:
        order = Order.objects.get(order_id=order_id)

    except Order.DoesNotExist:
        return Response(
            {"error": "Order not found."},
            status=404
        )

    if not payment_is_valid(order):
        return Response({
            "error": "Order is unpaid, invalid or a test order."
        }, status=400)

    if data["confirm"] and not live_enabled():
        return Response({"error": "Live shipment creation is disabled."}, status=403)

    try:
        validate_saved_package(order, data)
        if ShiprocketShipment.objects.filter(order=order).exists():
            return Response({"error": "Shipment record already exists."}, status=409)
        payload = prepare_shiprocket_order(
            order=order,
            weight=data["weight"],
            length=data["length"],
            breadth=data["breadth"],
            height=data["height"],
        )

        serviceability = check_serviceability(
            delivery_pincode=order.pincode,
            weight=float(data["weight"]),
            length=float(data["length"]),
            breadth=float(data["breadth"]),
            height=float(data["height"]),
            cod=0
        )

        if not serviceability["serviceable"]:
            return Response({
                "error": "No courier available for this package."
            }, status=400)

        selected = next((c for c in serviceability["available_couriers"]
                         if str(c["courier_id"]) == order.selected_courier_id), None)
        if selected is None:
            raise ValueError("Customer-selected courier is no longer available.")
        # Preview only: no external order is created.
        if not data["confirm"]:
            verify_live_cashfree_payment(order)
            return Response({
                "success": True,
                "preview": True,
                "order_id": order.order_id,
                "total_amount": str(order.total_amount),
                "package": {
                    key: data[key]
                    for key in [
                        "weight", "length",
                        "breadth", "height"
                    ]
                },
                "couriers": [selected],
            })

        if not live_enabled():
            return Response({
                "error": "Live shipment creation is disabled."
            }, status=403)

        # Reserve a unique local shipment record.
        with db_transaction.atomic():

            order = Order.objects.select_for_update().get(
                order_id=order_id
            )

            if not payment_is_valid(order):
                return Response({
                    "error": "Payment is no longer eligible."
                }, status=400)

            validate_saved_package(order, data)
            verify_live_cashfree_payment(order)
            payload = prepare_shiprocket_order(order=order, weight=data["weight"],
                length=data["length"], breadth=data["breadth"], height=data["height"])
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

        # External request happens after reservation.
        try:
            result = create_shiprocket_order(payload)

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
                update_fields=["shipping_status"]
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
        logger.exception("Shipment preparation failed")

        return Response({
            "error": "Unable to prepare shipment."
        }, status=500)


# =====================================
# LIST ALL SHIPMENTS
# =====================================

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


# =====================================
# SHIPMENT DETAILS
# =====================================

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

    return Response(shipment_data(shipment))


# =====================================
# SHIPMENT MANAGEMENT
# =====================================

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

            # Read-only courier availability.
            if action == "couriers":

                result = check_serviceability(
                    delivery_pincode=shipment.order.pincode,
                    weight=float(shipment.weight),
                    length=float(shipment.length),
                    breadth=float(shipment.breadth),
                    height=float(shipment.height),
                    cod=0
                )

                return Response(result)

            # Read-only tracking.
            if action == "track":

                if not shipment.awb_code:
                    return Response({
                        "error": "AWB has not been assigned."
                    }, status=400)

                result = track_shiprocket_shipment(
                    shipment.awb_code
                )

                return Response(result)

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

            if action != "cancel" and not payment_is_valid(
                shipment.order
            ):
                return Response({
                    "error": "Order payment is not eligible."
                }, status=400)

            if action in ("assign-awb", "pickup"):
                try:
                    validate_saved_package(shipment.order, {
                        key: getattr(shipment, key) for key in ("weight", "length", "breadth", "height")
                    })
                    verify_live_cashfree_payment(shipment.order)
                except ValueError as error:
                    return Response({"error": str(error)}, status=400)
                except RuntimeError as error:
                    return Response({"error": str(error)}, status=503)

            # ASSIGN AWB
            if action == "assign-awb":

                if shipment.awb_code:
                    return Response({
                        "error": "AWB already assigned."
                    }, status=409)

                courier_id = str(
                    request.data.get("courier_id", "")
                )

                if courier_id != shipment.order.selected_courier_id:
                    return Response({"error": "Use the customer-selected courier."}, status=400)

                if not courier_id.isdigit():
                    return Response({
                        "error": "Valid courier ID required."
                    }, status=400)

                available = check_serviceability(
                    delivery_pincode=shipment.order.pincode,
                    weight=float(shipment.weight),
                    length=float(shipment.length),
                    breadth=float(shipment.breadth),
                    height=float(shipment.height),
                    cod=0
                )

                selected = next(
                    (
                        courier for courier in
                        available["available_couriers"]
                        if str(courier["courier_id"])
                        == courier_id
                    ),
                    None
                )

                if not selected:
                    return Response({
                        "error": "Selected courier is unavailable."
                    }, status=400)

                result = assign_shiprocket_awb(
                    shipment.shipment_id,
                    courier_id
                )

                awb_data = result.get(
                    "response", {}
                ).get("data", {})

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

                shipment.shipping_charge = Decimal(
                    str(selected["shipping_charge"])
                )

                shipment.shipping_status = "AWB_ASSIGNED"

            # GENERATE LABEL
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

            # GENERATE INVOICE
            elif action == "invoice":

                return Response({"error": "Billing configuration is unverified. Invoice generation is disabled."}, status=400)

            
            # SCHEDULE PICKUP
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
                    or str(result.get("pickup_status")) != "1"
                ):
                    raise RuntimeError(
                        "Pickup scheduling was not confirmed."
                    )

                shipment.pickup_scheduled = True

                shipment.shipping_status = (
                    "PICKUP_SCHEDULED"
                )


            # GENERATE MANIFEST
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

            # CANCEL SHIPMENT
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

        # Prevent blind retries after an uncertain external action.
        if action in [
            "assign-awb", "pickup", "cancel"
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


# =====================================
# SHIPMENT TRACKING WEBHOOK
# =====================================

# Use shipment_status_id, not current_status_id: the code sets differ.
SHIPMENT_EVENT_MAP = {
    6: ("SHIPPED", "SHIPPED"),
    18: ("IN_TRANSIT", "SHIPPED"),
    17: ("OUT_FOR_DELIVERY", "OUT_FOR_DELIVERY"),
    7: ("DELIVERED", "DELIVERED"),
    8: ("CANCELLED", "CANCELLED"),
    45: ("CANCELLED", "CANCELLED"),
    42: ("SHIPPED", "SHIPPED"),
}

TRACKING_RANK = {
    "ORDER_PLACED": 0, "CONFIRMED": 1, "PACKED": 2,
    "SHIPPED": 3, "IN_TRANSIT": 4,
    "OUT_FOR_DELIVERY": 5, "DELIVERED": 6,
}


@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def delivery_webhook(request):
    expected_token = os.getenv("SHIPROCKET_WEBHOOK_TOKEN", "").strip()
    supplied_token = request.headers.get("x-api-key", "").strip()
    if not expected_token:
        return Response({"error": "Webhook configuration missing"}, status=503)
    if not supplied_token or not hmac.compare_digest(
        expected_token.encode("utf-8"), supplied_token.encode("utf-8")
    ):
        return Response({"error": "Invalid webhook token"}, status=403)

    if not isinstance(request.data, dict):
        return Response({"error": "Invalid payload"}, status=400)
    awb = str(request.data.get("awb") or request.data.get("awb_code") or "").strip()
    if not awb:
        return Response({"success": True, "message": "Webhook connected successfully"})
    if len(awb) > 100:
        return Response({"error": "Invalid AWB"}, status=400)

    code = str(request.data.get("shipment_status_id", ""))
    event = SHIPMENT_EVENT_MAP.get(int(code)) if code.isascii() and code.isdigit() and len(code) <= 3 else None
    if event is None:
        logger.info("Unsupported Shiprocket shipment status; manual review may be required")
        return Response({"success": True, "updated": False})
    new_status, timeline_status = event

    with db_transaction.atomic():
        matches = list(ShiprocketShipment.objects.select_for_update().filter(awb_code=awb)[:2])
        if len(matches) != 1:
            logger.warning("Shiprocket webhook AWB missing or ambiguous")
            return Response({"success": True, "updated": False})
        shipment = matches[0]
        order = Order.objects.select_for_update().get(pk=shipment.order_id)
        
        # Never update protected test orders.
        if order.is_test_order:
            logger.warning(
                "Tracking update ignored for protected test order"
            )

            return Response({
                "success": True,
                "updated": False
            })

        # Uncertain shipment operations require manual review.
        if shipment.shipping_status in (
            "REVIEW_REQUIRED",
            "CREATING",
        ):
            logger.warning(
                "Tracking update requires shipment reconciliation"
            )

            return Response({
                "success": True,
                "updated": False
            })

        latest = order.tracking_updates.order_by("-created_at", "-pk").first()
        previous = shipment.shipping_status
        latest_status = latest.status if latest else ""
        if previous in ("DELIVERED", "CANCELLED") or latest_status in ("DELIVERED", "CANCELLED"):
            return Response({"success": True, "updated": False})
        if new_status == "CANCELLED" and max(TRACKING_RANK.get(previous, -1), TRACKING_RANK.get(latest_status, -1)) >= 3:
            logger.warning("Cancellation after dispatch requires manual review")
            return Response({"success": True, "updated": False})
        if new_status != "CANCELLED" and TRACKING_RANK[new_status] < max(TRACKING_RANK.get(previous, -1), TRACKING_RANK.get(latest_status, -1)):
            return Response({"success": True, "updated": False})
        if previous == new_status and latest_status == timeline_status:
            return Response({"success": True, "updated": False})

        shipment.shipping_status = new_status
        shipment.save(update_fields=["shipping_status", "updated_at"])
        if latest_status != timeline_status:
            OrderTracking.objects.create(
                order=order,
                status=timeline_status,
                message="Courier update: " + new_status.replace("_", " ").title(),
                tracking_number=awb,
                carrier=shipment.courier_name or "",
            )
        # Never change payment status or issue refunds from a shipping event.
    return Response({"success": True, "updated": True})
