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

    # Until multi-package shipping is implemented,
    # only quote a single physical product.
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

        if not product:
            raise ValueError("Product unavailable.")

        if product.stock < quantity:
            raise ValueError("Insufficient stock.")

        if product.price <= 0:
            raise ValueError("Invalid product price.")

        package = {
            "weight": float(product.weight),
            "length": float(product.length),
            "breadth": float(product.breadth),
            "height": float(product.height),
        }

        if any(value <= 0 for value in package.values()):
            raise ValueError(
                "Package measurements are unavailable."
            )

        subtotal += product.price * quantity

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
            "total_payable": str(subtotal + charge),
        })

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
@permission_classes([IsAuthenticated])
def customer_shipping_quote(request):

    serializer = ShippingQuoteSerializer(
        data=request.data
    )

    serializer.is_valid(raise_exception=True)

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
            "error": "Shipping service temporarily unavailable."
        }, status=503)
