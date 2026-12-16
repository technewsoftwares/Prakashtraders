
from django.db import models
from django.contrib.auth.models import User


class Product(models.Model):
    CATEGORY_CHOICES = (
        ("refrigerator", "Refrigerator"),
        ("washing_machine", "Washing Machine"),
        ("microwave", "Microwave"),
        ("mixer", "Mixer"),
        ("grinder", "Grinder"),
        ("power_hob", "Power Hob"),
        ("chimney", "Chimney"),
        ("tower_fan", "Tower Fan"),
        ("rice_cooker", "E-Rice Cooker"),
        ("kettle", "E-Kettle"),
    )

    name = models.CharField(max_length=200)
    description = models.TextField(blank=True)

    category = models.CharField(
        max_length=30,
        choices=CATEGORY_CHOICES
    )

    brand = models.CharField(max_length=100)

    price = models.DecimalField(
        max_digits=10,
        decimal_places=2
    )

    discount_price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True
    )

    stock = models.PositiveIntegerField(default=0)
    rating = models.FloatField(default=0)
    reviews_count = models.PositiveIntegerField(default=0)

    image_1 = models.ImageField(
        upload_to="products/",
        null=True,
        blank=True
    )

    image_2 = models.ImageField(
        upload_to="products/",
        null=True,
        blank=True
    )

    image_3 = models.ImageField(
        upload_to="products/",
        null=True,
        blank=True
    )

    is_best_product = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name


class OTP(models.Model):
    email = models.EmailField()
    otp = models.CharField(max_length=6)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.email} - {self.otp}"


class UserProfile(models.Model):
    user = models.OneToOneField(
        User,
        on_delete=models.CASCADE
    )

    title = models.CharField(max_length=10, blank=True)
    first_name = models.CharField(max_length=50, blank=True)
    middle_name = models.CharField(max_length=50, blank=True)
    last_name = models.CharField(max_length=50, blank=True)

    gender = models.CharField(max_length=30, blank=True)
    mobile = models.CharField(max_length=20, blank=True)

    dob = models.DateField(null=True, blank=True)
    anniversary = models.DateField(null=True, blank=True)

    def __str__(self):
        return self.user.email


class UserAddress(models.Model):
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="addresses"
    )

    full_name = models.CharField(max_length=100)
    mobile = models.CharField(max_length=15)
    pincode = models.CharField(max_length=10)

    address = models.TextField()
    landmark = models.CharField(max_length=100, blank=True)
    locality = models.CharField(max_length=100)

    state = models.CharField(max_length=50)
    city = models.CharField(max_length=50)

    address_type = models.CharField(
        max_length=10,
        choices=[
            ("home", "Home"),
            ("work", "Work"),
            ("other", "Other")
        ]
    )

    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.full_name} - {self.city}"


class CorporateEnquiry(models.Model):
    ENQUIRY_TYPE_CHOICES = (
        ("Corporate Gifting", "Corporate Gifting"),
        ("Institutional Supply", "Institutional Supply"),
        ("Furniture Solutions", "Furniture Solutions"),
        ("General", "General"),
    )

    STATUS_CHOICES = (
        ("New", "New"),
        ("Contacted", "Contacted"),
        ("Completed", "Completed"),
    )

    name = models.CharField(max_length=100)
    email = models.EmailField()
    phone = models.CharField(max_length=20, blank=True)
    company = models.CharField(max_length=150, blank=True)

    enquiry_type = models.CharField(
        max_length=50,
        choices=ENQUIRY_TYPE_CHOICES,
        default="General"
    )

    message = models.TextField()

    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default="New"
    )

    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.name} - {self.enquiry_type}"


# ==========================================
# CUSTOMER WISHLIST
# ==========================================

class Wishlist(models.Model):

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="wishlist_items"
    )

    product = models.ForeignKey(
        "products.Product",
        on_delete=models.CASCADE,
        related_name="wishlist_entries"
    )

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]

        constraints = [
            models.UniqueConstraint(
                fields=["user", "product"],
                name="unique_user_wishlist_product"
            )
        ]

    def __str__(self):
        return f"{self.user_id} - {self.product_id}"

class CartItem(models.Model):
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="cart_items"
    )

    product = models.ForeignKey(
        "products.Product",
        on_delete=models.CASCADE,
        related_name="customer_cart_items"
    )

    quantity = models.PositiveIntegerField(default=1)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-id"]

        constraints = [
            models.UniqueConstraint(
                fields=["user", "product"],
                name="unique_customer_cart_product"
            ),
            models.CheckConstraint(
                condition=models.Q(
                    quantity__gte=1,
                    quantity__lte=100
                ),
                name="valid_customer_cart_quantity"
            ),
        ]

    def __str__(self):
        return (
            f"{self.user_id} - "
            f"{self.product_id} x {self.quantity}"
        )
