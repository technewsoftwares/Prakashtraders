
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("products", "0007_product_indexes"),
    ]

    operations = [
        migrations.AddField(
            model_name="product",
            name="weight",
            field=models.DecimalField(
                max_digits=8,
                decimal_places=2,
                default=0.50,
                help_text="Product weight in KG",
            ),
        ),
        migrations.AddField(
            model_name="product",
            name="length",
            field=models.DecimalField(
                max_digits=8,
                decimal_places=2,
                default=10.00,
                help_text="Package length in CM",
            ),
        ),
        migrations.AddField(
            model_name="product",
            name="breadth",
            field=models.DecimalField(
                max_digits=8,
                decimal_places=2,
                default=10.00,
                help_text="Package breadth in CM",
            ),
        ),
        migrations.AddField(
            model_name="product",
            name="height",
            field=models.DecimalField(
                max_digits=8,
                decimal_places=2,
                default=10.00,
                help_text="Package height in CM",
            ),
        ),
    ]
