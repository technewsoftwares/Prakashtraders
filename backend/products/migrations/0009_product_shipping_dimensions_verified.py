
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("products", "0008_product_shipping_dimensions"),
    ]

    operations = [
        migrations.AlterField(
            model_name="product",
            name="weight",
            field=models.DecimalField(
                max_digits=8,
                decimal_places=2,
                default=0.50,
                help_text="Actual packed product weight in KG",
            ),
        ),

        migrations.AddField(
            model_name="product",
            name="shipping_dimensions_verified",
            field=models.BooleanField(
                default=False,
                help_text=(
                    "Enable only after verifying the actual "
                    "packed weight and package dimensions."
                ),
            ),
        ),
    ]
