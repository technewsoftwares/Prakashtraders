from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("orders", "0010_order_delivery_details"),
    ]

    operations = [
        migrations.AddField(
            model_name="order",
            name="product_subtotal",
            field=models.DecimalField(
                max_digits=10,
                decimal_places=2,
                null=True,
                blank=True,
            ),
        ),
        migrations.AddField(
            model_name="order",
            name="shipping_charge",
            field=models.DecimalField(
                max_digits=10,
                decimal_places=2,
                default=0,
            ),
        ),
        migrations.AddField(
            model_name="order",
            name="selected_courier_id",
            field=models.CharField(
                max_length=100,
                blank=True,
                default="",
            ),
        ),
        migrations.AddField(
            model_name="order",
            name="selected_courier_name",
            field=models.CharField(
                max_length=150,
                blank=True,
                default="",
            ),
        ),
        migrations.AddField(
            model_name="order",
            name="package_details",
            field=models.JSONField(
                default=dict,
                blank=True,
            ),
        ),
    ]
