
from rest_framework import serializers
from .models import Product


class ProductSerializer(serializers.ModelSerializer):

    sku = serializers.CharField(max_length=100, allow_blank=True, allow_null=True, required=False)

    def validate_sku(self, value):
        value = value.strip() if value else None
        if not value:
            return None
        qs = Product.objects.filter(sku=value)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("SKU already exists.")
        return value

    def validate_hsn_code(self, value):
        value = value.strip()
        if value and (not value.isascii() or not value.isdigit() or len(value) not in (4, 6, 8)):
            raise serializers.ValidationError("Enter a verified 4, 6 or 8 digit HSN code.")
        return value

    def validate_gst_rate(self, value):
        if value is not None and not 0 <= value <= 100:
            raise serializers.ValidationError("GST rate must be between 0 and 100.")
        return value

    class Meta:
        model = Product
        fields = "__all__"


class ProductListSerializer(serializers.ModelSerializer):

    class Meta:
        model = Product

        fields = [
            "id",
            "name",
            "description",
            "category",
            "brand",
            "original_price",
            "price",
            "discount_price",
            "stock",
            "rating",
            "reviews_count",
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
        ]
