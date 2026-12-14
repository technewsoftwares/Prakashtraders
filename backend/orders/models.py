from django.db import models
from django.contrib.auth.models import User

class Order(models.Model):
    user = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="orders"
    )
    order_id = models.CharField(max_length=100, unique=True)
    cashfree_order_id = models.CharField(
        max_length=100,
        unique=True,
        null=True,
        blank=True
    )
    name = models.CharField(max_length=100)
    mobile = models.CharField(
    max_length=15,
    default="",
    blank=True
)
    
    email = models.EmailField(
        max_length=254,
        blank=True,
        default=""
    )

    address = models.TextField()

    city = models.CharField(
        max_length=100,
        blank=True,
        default=""
    )

    district = models.CharField(
        max_length=100,
        blank=True,
        default=""
    )

    state = models.CharField(
        max_length=100,
        blank=True,
        default=""
    )

    pincode = models.CharField(max_length=10)
    product_subtotal = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True
    )

    shipping_charge = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=0
    )

    selected_courier_id = models.CharField(
        max_length=100,
        blank=True,
        default=""
    )

    selected_courier_name = models.CharField(
        max_length=150,
        blank=True,
        default=""
    )

    package_details = models.JSONField(
        default=dict,
        blank=True
    )
    is_test_order = models.BooleanField(default=False)
    fulfillment_approved = models.BooleanField(default=False)
    total_amount = models.DecimalField(max_digits=10, decimal_places=2)
    status = models.CharField(
        max_length=10,
        choices=[
            ("PENDING", "Pending"),
            ("PAID", "Paid"),
            ("FAILED", "Failed"),
        ],
        default="PENDING"
    )
    created_at = models.DateTimeField(auto_now_add=True)


class OrderItem(models.Model):
    order = models.ForeignKey(
        Order,
        related_name="items",
        on_delete=models.CASCADE
    )
    billing_snapshot = models.JSONField(null=True, blank=True, editable=False)
    product_name = models.CharField(max_length=100)

    product_image = models.URLField(
        max_length=1000,
        blank=True,
        null=True
    )

    price = models.DecimalField(max_digits=10, decimal_places=2)
    quantity = models.IntegerField()

    def __str__(self):
        return f"{self.product_name} ({self.quantity})"


class Transaction(models.Model):
    order = models.OneToOneField(
        Order,
        on_delete=models.CASCADE,
        related_name="transaction"
    )
    transaction_id = models.CharField(max_length=100)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    status = models.CharField(
        max_length=10,
        choices=[
            ("PENDING", "Pending"),
            ("PAID", "Paid"),
            ("FAILED", "Failed"),
        ],
        default="PENDING"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.transaction_id


class OrderTracking(models.Model):
    STATUS_CHOICES = [
        ("ORDER_PLACED", "Order Placed"),
        ("CONFIRMED", "Order Confirmed"),
        ("PACKED", "Packed"),
        ("SHIPPED", "Shipped"),
        ("OUT_FOR_DELIVERY", "Out for Delivery"),
        ("DELIVERED", "Delivered"),
        ("CANCELLED", "Cancelled"),
    ]

    order = models.ForeignKey(
        Order,
        on_delete=models.CASCADE,
        related_name="tracking_updates"
    )

    status = models.CharField(
        max_length=30,
        choices=STATUS_CHOICES
    )

    message = models.CharField(
        max_length=255,
        blank=True,
        default=""
    )

    tracking_number = models.CharField(
        max_length=100,
        blank=True,
        null=True
    )

    carrier = models.CharField(
        max_length=100,
        blank=True,
        null=True
    )

    location = models.CharField(
        max_length=255,
        blank=True,
        null=True
    )

    created_at = models.DateTimeField(
        auto_now_add=True
    )

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        return f"{self.order.order_id} - {self.status}"


class ShiprocketShipment(models.Model):

    order = models.OneToOneField(
        Order,
        on_delete=models.PROTECT,
        related_name="shiprocket_shipment"
    )

    shiprocket_order_id = models.CharField(
        max_length=100,
        blank=True,
        null=True,
        unique=True
    )

    shipment_id = models.CharField(
        max_length=100,
        blank=True,
        null=True,
        unique=True
    )

    awb_code = models.CharField(
        max_length=100,
        blank=True,
        null=True
    )

    courier_id = models.CharField(
        max_length=100,
        blank=True,
        null=True
    )

    courier_name = models.CharField(
        max_length=150,
        blank=True,
        default=""
    )

    shipping_status = models.CharField(
        max_length=100,
        default="NOT_CREATED"
    )

    shipping_charge = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=0
    )

    weight = models.DecimalField(
        max_digits=10,
        decimal_places=3,
        null=True,
        blank=True
    )

    length = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True
    )

    breadth = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True
    )

    height = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True
    )

    tracking_url = models.URLField(
        max_length=1000,
        blank=True,
        null=True
    )

    invoice_url = models.URLField(max_length=1000, blank=True, null=True)

    label_url = models.URLField(
        max_length=1000,
        blank=True,
        null=True
    )

    pickup_scheduled = models.BooleanField(
        default=False
    )

    created_at = models.DateTimeField(
        auto_now_add=True
    )

    updated_at = models.DateTimeField(
        auto_now=True
    )

    def __str__(self):
        return f"{self.order.order_id} - {self.shipping_status}"



class InvoiceSequence(models.Model):
    financial_year = models.CharField(max_length=7, unique=True)
    last_number = models.PositiveIntegerField(default=0)


class SalesInvoice(models.Model):
    order = models.OneToOneField(Order, on_delete=models.PROTECT, related_name="sales_invoice")
    number = models.CharField(max_length=16, unique=True)
    issued_at = models.DateTimeField(auto_now_add=True)
    snapshot = models.JSONField(editable=False)
