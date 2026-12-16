
from django.db import transaction
from django.shortcuts import get_object_or_404

from rest_framework import serializers, status
from rest_framework.response import Response

from products.models import Product
from products.serializers import ProductListSerializer

from .models import CartItem
from .wishlist_views import WishlistBaseView


# ==========================================
# CART SERIALIZERS
# ==========================================

class CartInputSerializer(serializers.Serializer):

    product_id = serializers.IntegerField(
        min_value=1
    )

    quantity = serializers.IntegerField(
        min_value=1,
        max_value=100,
        default=1
    )


class CartQuantitySerializer(serializers.Serializer):

    quantity = serializers.IntegerField(
        min_value=1,
        max_value=100
    )


# ==========================================
# SERIALIZE CART ITEM
# ==========================================

def serialize_cart_item(item, request):

    data = dict(
        ProductListSerializer(
            item.product,
            context={"request": request}
        ).data
    )

    data["qty"] = item.quantity

    data["stock"] = item.product.stock

    data["is_active"] = item.product.is_active

    return data


# ==========================================
# CUSTOMER CART
# ==========================================

class CartView(WishlistBaseView):

    # GET CUSTOMER CART

    def get(self, request):

        entries = CartItem.objects.filter(
            user=request.user
        ).select_related("product")

        items = [
            serialize_cart_item(item, request)
            for item in entries
        ]

        return Response({
            "success": True,
            "cart": items,
            "count": len(items)
        })

    # ADD PRODUCT TO CART

    @transaction.atomic
    def post(self, request):

        serializer = CartInputSerializer(
            data=request.data
        )

        serializer.is_valid(
            raise_exception=True
        )

        product_id = serializer.validated_data[
            "product_id"
        ]

        quantity = serializer.validated_data[
            "quantity"
        ]

        product = get_object_or_404(
            Product.objects.select_for_update(),
            pk=product_id,
            is_active=True
        )

        existing = CartItem.objects.filter(
            user=request.user,
            product=product
        ).first()

        required_quantity = (
            existing.quantity
            if existing
            else quantity
        )

        if product.stock < required_quantity:

            return Response(
                {
                    "success": False,
                    "message": "Insufficient stock."
                },
                status=status.HTTP_409_CONFLICT
            )

        item, created = CartItem.objects.get_or_create(
            user=request.user,
            product=product,
            defaults={
                "quantity": quantity
            }
        )

        return Response(
            {
                "success": True,
                "created": created,
                "message": (
                    "Added to cart"
                    if created
                    else "Product already in cart"
                ),
                "product": serialize_cart_item(
                    item,
                    request
                )
            },
            status=(
                status.HTTP_201_CREATED
                if created
                else status.HTTP_200_OK
            )
        )


# ==========================================
# CART PRODUCT OPERATIONS
# ==========================================

class CartDetailView(WishlistBaseView):

    # UPDATE PRODUCT QUANTITY

    @transaction.atomic
    def patch(self, request, product_id):

        serializer = CartQuantitySerializer(
            data=request.data
        )

        serializer.is_valid(
            raise_exception=True
        )

        quantity = serializer.validated_data[
            "quantity"
        ]

        product = get_object_or_404(
            Product.objects.select_for_update(),
            pk=product_id,
            is_active=True
        )

        item = get_object_or_404(
            CartItem.objects.select_for_update(),
            user=request.user,
            product=product
        )

        if product.stock < quantity:

            return Response(
                {
                    "success": False,
                    "message": "Insufficient stock."
                },
                status=status.HTTP_409_CONFLICT
            )

        item.quantity = quantity

        item.save(
            update_fields=[
                "quantity",
                "updated_at"
            ]
        )

        return Response({
            "success": True,
            "product": serialize_cart_item(
                item,
                request
            )
        })

    # REMOVE PRODUCT FROM CART

    @transaction.atomic
    def delete(self, request, product_id):

        deleted, _ = CartItem.objects.filter(
            user=request.user,
            product_id=product_id
        ).delete()

        return Response({
            "success": True,
            "removed": deleted > 0,
            "message": "Product removed from cart"
        })
