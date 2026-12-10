
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("orders", "0009_shiprocketshipment"),
    ]

    operations = [
        migrations.AddField(
            model_name="order",
            name="email",
            field=models.EmailField(
                max_length=254,
                blank=True,
                default="",
            ),
        ),

        migrations.AddField(
            model_name="order",
            name="city",
            field=models.CharField(
                max_length=100,
                blank=True,
                default="",
            ),
        ),

        migrations.AddField(
            model_name="order",
            name="district",
            field=models.CharField(
                max_length=100,
                blank=True,
                default="",
            ),
        ),

        migrations.AddField(
            model_name="order",
            name="state",
            field=models.CharField(
                max_length=100,
                blank=True,
                default="",
            ),
        ),
    ]
