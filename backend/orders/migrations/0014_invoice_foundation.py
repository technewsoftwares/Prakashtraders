from django.db import migrations, models
import django.db.models.deletion

class Migration(migrations.Migration):
    dependencies = [("orders", "0013_shipment_invoice_url"), ("products", "0010_product_billing_fields")]
    operations = [
        migrations.AddField(model_name="orderitem", name="billing_snapshot", field=models.JSONField(null=True, blank=True, editable=False)),
        migrations.CreateModel(name="InvoiceSequence", fields=[("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")), ("financial_year", models.CharField(max_length=7, unique=True)), ("last_number", models.PositiveIntegerField(default=0))]),
        migrations.CreateModel(name="SalesInvoice", fields=[("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")), ("number", models.CharField(max_length=16, unique=True)), ("issued_at", models.DateTimeField(auto_now_add=True)), ("snapshot", models.JSONField(editable=False)), ("order", models.OneToOneField(on_delete=django.db.models.deletion.PROTECT, related_name="sales_invoice", to="orders.order"))]),
    ]
