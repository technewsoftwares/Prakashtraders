
from django.db import models


class Product(models.Model):

    name = models.CharField(max_length=255)

    sku = models.CharField(max_length=100, unique=True, null=True, blank=True)
    hsn_code = models.CharField(max_length=8, blank=True, default="")
    gst_rate = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)

    description = models.TextField(blank=True)

    category = models.CharField(
        max_length=100,
        db_index=True
    )

    brand = models.CharField(
        max_length=100,
        blank=True,
        db_index=True
    )

    original_price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        blank=True,
        null=True
    )

    price = models.DecimalField(
        max_digits=10,
        decimal_places=2
    )

    discount_price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        blank=True,
        null=True
    )

    stock = models.IntegerField()

    rating = models.FloatField(default=0)

    reviews_count = models.IntegerField(default=0)

    is_active = models.BooleanField(
        default=True,
        db_index=True
    )

    is_best_product = models.BooleanField(
        default=False,
        db_index=True
    )

    created_at = models.DateField(auto_now_add=True)

    # PRODUCT IMAGES

    image_1 = models.ImageField(
        upload_to="products/",
        blank=True,
        null=True
    )

    image_2 = models.ImageField(
        upload_to="products/",
        blank=True,
        null=True
    )

    image_3 = models.ImageField(
        upload_to="products/",
        blank=True,
        null=True
    )

    image_4 = models.ImageField(
        upload_to="products/",
        blank=True,
        null=True
    )

    image_5 = models.ImageField(
        upload_to="products/",
        blank=True,
        null=True
    )

    # SHIPROCKET SHIPPING DETAILS

    weight = models.DecimalField(
        max_digits=8,
        decimal_places=2,
        default=0.50,
        help_text="Actual packed product weight in KG"
    )

    length = models.DecimalField(
        max_digits=8,
        decimal_places=2,
        default=10.00,
        help_text="Package length in CM"
    )

    breadth = models.DecimalField(
        max_digits=8,
        decimal_places=2,
        default=10.00,
        help_text="Package breadth in CM"
    )

    height = models.DecimalField(
        max_digits=8,
        decimal_places=2,
        default=10.00,
        help_text="Package height in CM"
    )

    # SHIPPING DIMENSIONS VERIFICATION

    shipping_dimensions_verified = models.BooleanField(
        default=False,
        help_text=(
            "Enable only after verifying the actual "
            "packed weight and package dimensions."
        )
    )

    # DATABASE INDEXES

    class Meta:

        indexes = [

            models.Index(
                fields=["category", "is_active"],
                name="products_cat_active_idx",
            ),

            models.Index(
                fields=["brand", "is_active"],
                name="products_brand_active_idx",
            ),

            models.Index(
                fields=["is_best_product", "is_active"],
                name="products_best_active_idx",
            ),

        ]

    def __str__(self):
        return self.name
