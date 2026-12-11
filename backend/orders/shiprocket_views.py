
import os
import hmac
import logging

from decimal import Decimal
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
        "pickup_scheduled": shipment.pickup_scheduled,
    }


def live_enabled():

    return os.getenv(
        "SHIPROCKET_LIVE_ENABLED", "false"
    ).lower() == "true"


def payment_is_valid(order):

    return (
        order.status == "PAID"
        and order.total_amount > Decimal("1.00")
        and Transaction.objects.filter(
            order=order,
            status="PAID",
            amount=order.total_amount,
        ).exclude(transaction_id="").exists()
    )


# =====================================
# PREVIEW AND CREATE SHIPMENT
# =====================================

@api_view(["POST"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsAdminUser])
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

    try:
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

        # Preview only: no external order is created.
        if not data["confirm"]:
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
                "couriers": serviceability[
                    "available_couriers"
                ],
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

            shipment, created = (
                ShiprocketShipment.objects.get_or_create(
                    order=order,
                    defaults={
                        "weight": data["weight"],
                        "length": data["length"],
                        "breadth": data["breadth"],
                        "height": data["height"],
                        "shipping_status": "CREATING",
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
@permission_classes([IsAdminUser])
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
@permission_classes([IsAdminUser])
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
@permission_classes([IsAdminUser])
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

            # ASSIGN AWB
            if action == "assign-awb":

                if shipment.awb_code:
                    return Response({
                        "error": "AWB already assigned."
                    }, status=409)

                courier_id = str(
                    request.data.get("courier_id", "")
                )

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

                result = generate_shiprocket_invoice(
                    shipment.shiprocket_order_id
                )

                if not result.get("invoice_url"):
                    raise RuntimeError(
                        "Invoice generation was not confirmed."
                    )

            # SCHEDULE PICKUP
            elif action == "pickup":

                if not shipment.awb_code:
                    return Response({
                        "error": "Assign AWB first."
                    }, status=400)

                if shipment.pickup_scheduled:
                    return Response({
                        "error": "Pickup already scheduled."
                    }, status=409)

                result = schedule_shiprocket_pickup(
                    shipment.shipment_id
                )

                if str(result.get("pickup_status")) != "1":
                    raise RuntimeError(
                        "Pickup scheduling was not confirmed."
                    )

                shipment.pickup_scheduled = True
                shipment.shipping_status = "PICKUP_SCHEDULED"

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

@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def delivery_webhook(request):
    expected_token = os.getenv("SHIPROCKET_WEBHOOK_TOKEN", "").strip()
    supplied_token = request.headers.get("x-api-key", "").strip()

    if not expected_token:
        logger.error("Webhook token not configured")
        return Response({"error": "Webhook configuration missing"}, status=503)

    if not supplied_token or not hmac.compare_digest(expected_token, supplied_token):
        logger.warning("Webhook authentication failed")
        return Response({"error": "Invalid webhook token"}, status=403)

    logger.info("Webhook authentication successful")
    if not hasattr(request.data, "get"):
        return Response({"error": "Invalid payload"}, status=400)

    awb_code = str(request.data.get("awb") or request.data.get("awb_code") or "").strip()
    if not awb_code:
        return Response({"success": True, "message": "Webhook connected successfully"}, status=200)

    if ShiprocketShipment.objects.filter(awb_code=awb_code).exists():
        logger.info("Tracking notification received for known shipment")

    return Response({"success": True, "message": "Webhook received successfully"}, status=200)
