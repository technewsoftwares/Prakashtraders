
from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0009_wishlist"),
        ("products", "0010_product_billing_fields"),
        migrations.swappable_dependency(
            settings.AUTH_USER_MODEL
        ),
    ]

    operations = [

        migrations.CreateModel(

            name="CartItem",

            fields=[

                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID"
                    )
                ),

                (
                    "quantity",
                    models.PositiveIntegerField(
                        default=1
                    )
                ),

                (
                    "created_at",
                    models.DateTimeField(
                        auto_now_add=True
                    )
                ),

                (
                    "updated_at",
                    models.DateTimeField(
                        auto_now=True
                    )
                ),

                (
                    "product",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="customer_cart_items",
                        to="products.product"
                    )
                ),

                (
                    "user",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="cart_items",
                        to=settings.AUTH_USER_MODEL
                    )
                ),

            ],

            options={
                "ordering": [
                    "-created_at",
                    "-id"
                ]
            },

        ),

        migrations.AddConstraint(

            model_name="cartitem",

            constraint=models.UniqueConstraint(
                fields=("user", "product"),
                name="unique_customer_cart_product"
            ),

        ),

        migrations.AddConstraint(

            model_name="cartitem",

            constraint=models.CheckConstraint(
                condition=models.Q(
                    quantity__gte=1,
                    quantity__lte=100
                ),
                name="valid_customer_cart_quantity"
            ),

        ),

    ]
