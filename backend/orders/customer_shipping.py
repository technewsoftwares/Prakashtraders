from accounts.permissions import IsCustomer, IsAdministrator, IsCustomerOrAdministrator

import math

from decimal import Decimal, InvalidOperation

from rest_framework import serializers
from rest_framework.decorators import (
    api_view,
    authentication_classes,
    permission_classes,
)
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework_simplejwt.authentication import (
    JWTAuthentication,
)

from products.models import Product
from .shiprocket import check_serviceability


class ShippingItemSerializer(serializers.Serializer):

    id = serializers.IntegerField(min_value=1)

    qty = serializers.IntegerField(
        min_value=1,
        max_value=100,
    )


class ShippingQuoteSerializer(serializers.Serializer):

    pincode = serializers.RegexField(
        regex=r"^[1-9][0-9]{5}$"
    )

    items = ShippingItemSerializer(
        many=True,
        allow_empty=False,
        max_length=50,
    )


def calculate_shipping(pincode, items):

    quantities = {}

    for item in items:

        product_id = item["id"]

        quantities[product_id] = (
            quantities.get(product_id, 0)
            + item["qty"]
        )

    # Single-package shipping restriction

    if sum(quantities.values()) != 1:

        raise ValueError(
            "Contact Prakash Traders for a "
            "multi-item shipping quotation."
        )

    subtotal = Decimal("0.00")

    package = {}

    for product_id, quantity in quantities.items():

        product = Product.objects.filter(
            id=product_id,
            is_active=True,
        ).first()

        # PRODUCT AVAILABILITY

        if not product:

            raise ValueError(
                "Product unavailable."
            )

        # STOCK VALIDATION

        if product.stock < quantity:

            raise ValueError(
                "Insufficient stock."
            )

        # PRICE VALIDATION

        if (
            not product.price.is_finite()
            or product.price <= 0
        ):

            raise ValueError(
                "Invalid product price."
            )

        # SHIPPING DIMENSIONS VERIFICATION

        if not product.shipping_dimensions_verified:

            raise ValueError(
                "Shipping measurements for this product "
                "have not been verified yet. "
                "Please contact Prakash Traders "
                "for delivery assistance."
            )

        # ACTUAL PACKAGE MEASUREMENTS

        try:

            package = {
                "weight": float(product.weight),
                "length": float(product.length),
                "breadth": float(product.breadth),
                "height": float(product.height),
            }

        except (
            TypeError,
            ValueError,
            OverflowError,
        ):

            raise ValueError(
                "Package measurements are unavailable."
            )

        # VALIDATE ALL MEASUREMENTS

        if any(
            not math.isfinite(value) or value <= 0
            for value in package.values()
        ):

            raise ValueError(
                "Invalid package measurements. "
                "Please contact Prakash Traders."
            )

        subtotal += product.price * quantity

    # SHIPROCKET SERVICEABILITY

    result = check_serviceability(
        delivery_pincode=pincode,
        weight=package["weight"],
        length=package["length"],
        breadth=package["breadth"],
        height=package["height"],
        cod=0,
    )

    couriers = []

    for courier in result["available_couriers"]:

        try:

            charge = Decimal(
                str(courier["shipping_charge"])
            )

            if not charge.is_finite() or charge < 0:

                continue

            charge = charge.quantize(
                Decimal("0.01")
            )

        except (
            InvalidOperation,
            TypeError,
            ValueError,
            KeyError,
        ):

            continue

        if not courier.get("courier_id"):

            continue

        couriers.append({

            "courier_id": courier["courier_id"],

            "courier_name": courier["courier_name"],

            "shipping_charge": str(charge),

            "estimated_delivery_days": courier.get(
                "estimated_delivery_days"
            ),

            "estimated_delivery_date": courier.get(
                "estimated_delivery_date"
            ),

            "total_payable": str(
                subtotal + charge
            ),

        })

    # SORT COURIERS BY SHIPPING CHARGE

    couriers.sort(
        key=lambda courier: Decimal(
            courier["shipping_charge"]
        )
    )

    return {

        "serviceable": bool(couriers),

        "pincode": pincode,

        "product_subtotal": str(subtotal),

        "package": package,

        "available_couriers": couriers,

    }


@api_view(["POST"])
@authentication_classes([JWTAuthentication])
@permission_classes([IsCustomer])
def customer_shipping_quote(request):

    serializer = ShippingQuoteSerializer(
        data=request.data
    )

    serializer.is_valid(
        raise_exception=True
    )

    try:

        result = calculate_shipping(
            serializer.validated_data["pincode"],
            serializer.validated_data["items"],
        )

        return Response(result)

    except ValueError as error:

        return Response({

            "error": str(error)

        }, status=400)

    except RuntimeError:

        return Response({

            "error": (
                "Shipping service temporarily unavailable."
            )

        }, status=503)

