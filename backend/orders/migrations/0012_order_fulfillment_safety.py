from django.db import migrations, models

def mark_tests(apps, schema_editor):
    Order = apps.get_model("orders", "Order")
    Order.objects.using(schema_editor.connection.alias).filter(order_id__in=('ORD_19115642da', 'ORD_68832c36c0', 'ORD_1a64c24441', 'ORD_518dc9fee3', 'ORD_9693a183b7', 'ORD_97da4b1e93', 'ORD_e33ccb650c', 'ORD_41c1592ccb')).update(is_test_order=True, fulfillment_approved=False)

class Migration(migrations.Migration):
    dependencies = [("orders", "0011_order_shipping_details")]
    operations = [
        migrations.AddField(model_name="order", name="is_test_order", field=models.BooleanField(default=False)),
        migrations.AddField(model_name="order", name="fulfillment_approved", field=models.BooleanField(default=False)),
        migrations.RunPython(mark_tests, migrations.RunPython.noop),
    ]
