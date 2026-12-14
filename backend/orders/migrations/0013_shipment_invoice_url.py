from django.db import migrations, models

class Migration(migrations.Migration):
    dependencies = [("orders", "0012_order_fulfillment_safety")]
    operations = [migrations.AddField(model_name="shiprocketshipment", name="invoice_url", field=models.URLField(max_length=1000, blank=True, null=True))]
