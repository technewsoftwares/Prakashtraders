
from rest_framework import serializers
from .models import Product


# ==========================================
# COMPLETE PRODUCT SERIALIZER
# ==========================================

class ProductSerializer(serializers.ModelSerializer):

    sku = serializers.CharField(
        max_length=100,
        allow_blank=True,
        allow_null=True,
        required=False
    )

    # ======================================
    # SKU VALIDATION
    # ======================================

    def validate_sku(self, value):

        value = value.strip() if value else None

        if not value:
            return None

        qs = Product.objects.filter(
            sku=value
        )

        if self.instance is not None:

            qs = qs.exclude(
                pk=self.instance.pk
            )

        if qs.exists():

            raise serializers.ValidationError(
                "SKU already exists."
            )

        return value

    # ======================================
    # HSN CODE VALIDATION
    # ======================================

    def validate_hsn_code(self, value):

        value = value.strip()

        if value and (
            not value.isascii()
            or not value.isdigit()
            or len(value) not in (4, 6, 8)
        ):

            raise serializers.ValidationError(
                "Enter a verified 4, 6 or 8 digit HSN code."
            )

        return value

    # ======================================
    # GST RATE VALIDATION
    # ======================================

    def validate_gst_rate(self, value):

        if value is not None and not 0 <= value <= 100:

            raise serializers.ValidationError(
                "GST rate must be between 0 and 100."
            )

        return value

    # ======================================
    # MODEL CONFIGURATION
    # ======================================

    class Meta:

        model = Product

        fields = "__all__"


# ==========================================
# PRODUCT LIST SERIALIZER
# ==========================================

class ProductListSerializer(serializers.ModelSerializer):

    shipping_dimensions_verified = (
        serializers.BooleanField(
            read_only=True
        )
    )

    class Meta:

        model = Product

        fields = [

            # PRODUCT INFORMATION

            "id",
            "name",
            "description",
            "category",
            "brand",

            # PRODUCT PRICING

            "original_price",
            "price",
            "discount_price",

            # STOCK AND PRODUCT STATUS

            "stock",
            "is_active",
            "is_best_product",

            # RATINGS

            "rating",
            "reviews_count",

            # PRODUCT IMAGES

            "image_1",
            "image_2",
            "image_3",
            "image_4",
            "image_5",

            # SHIPROCKET PACKAGE DETAILS

            "weight",
            "length",
            "breadth",
            "height",

            # SHIPPING VERIFICATION STATUS

            "shipping_dimensions_verified",

        ]
