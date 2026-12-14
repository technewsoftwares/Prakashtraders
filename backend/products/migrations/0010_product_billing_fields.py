from django.db import migrations, models

class Migration(migrations.Migration):
    dependencies = [("products", "0009_product_shipping_dimensions_verified")]
    operations = [
        migrations.AddField(model_name="product", name="sku", field=models.CharField(max_length=100, unique=True, null=True, blank=True)),
        migrations.AddField(model_name="product", name="hsn_code", field=models.CharField(max_length=8, blank=True, default="")),
        migrations.AddField(model_name="product", name="gst_rate", field=models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)),
    ]
