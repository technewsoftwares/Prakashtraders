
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
