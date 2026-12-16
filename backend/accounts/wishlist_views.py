
from django.shortcuts import get_object_or_404

from rest_framework import serializers, status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import BasePermission

from rest_framework_simplejwt.authentication import JWTAuthentication

from products.models import Product
from products.serializers import ProductListSerializer

from .models import Wishlist


class IsCustomer(BasePermission):

    message = "Customer account required."

    def has_permission(self, request, view):

        user = request.user

        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and not user.is_staff
            and not user.is_superuser
        )


class WishlistInputSerializer(serializers.Serializer):

    product_id = serializers.IntegerField(
        min_value=1
    )


class WishlistBaseView(APIView):

    authentication_classes = [JWTAuthentication]
    permission_classes = [IsCustomer]

    def finalize_response(
        self,
        request,
        response,
        *args,
        **kwargs
    ):

        response = super().finalize_response(
            request,
            response,
            *args,
            **kwargs
        )

        response["Cache-Control"] = "private, no-store"

        return response


class WishlistView(WishlistBaseView):

    # ======================================
    # GET CUSTOMER WISHLIST
    # ======================================

    def get(self, request):

        entries = Wishlist.objects.filter(
            user=request.user,
            product__is_active=True
        ).select_related("product")

        products = [
            entry.product
            for entry in entries
        ]

        serializer = ProductListSerializer(
            products,
            many=True,
            context={"request": request}
        )

        return Response({
            "success": True,
            "wishlist": serializer.data,
            "count": len(products)
        })

    # ======================================
    # ADD PRODUCT
    # ======================================

    def post(self, request):

        serializer = WishlistInputSerializer(
            data=request.data
        )

        serializer.is_valid(
            raise_exception=True
        )

        product = get_object_or_404(
            Product,
            pk=serializer.validated_data["product_id"],
            is_active=True
        )

        entry, created = Wishlist.objects.get_or_create(
            user=request.user,
            product=product
        )

        product_data = ProductListSerializer(
            product,
            context={"request": request}
        ).data

        return Response(
            {
                "success": True,
                "created": created,
                "message": (
                    "Added to wishlist"
                    if created
                    else "Product already in wishlist"
                ),
                "product": product_data
            },
            status=(
                status.HTTP_201_CREATED
                if created
                else status.HTTP_200_OK
            )
        )


class WishlistDetailView(WishlistBaseView):

    # ======================================
    # REMOVE PRODUCT
    # ======================================

    def delete(self, request, product_id):

        deleted, _ = Wishlist.objects.filter(
            user=request.user,
            product_id=product_id
        ).delete()

        return Response({
            "success": True,
            "removed": deleted > 0,
            "message": (
                "Removed from wishlist"
                if deleted
                else "Product is not in wishlist"
            )
        })
