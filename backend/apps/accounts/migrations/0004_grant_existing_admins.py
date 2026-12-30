from django.db import migrations

ALL = ["registrations", "members", "logs"]


def grant(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    for u in User.objects.filter(role="admin", status="approved"):
        u.permissions = ALL
        u.save(update_fields=["permissions"])


class Migration(migrations.Migration):
    dependencies = [("accounts", "0003_admin_permissions")]
    operations = [migrations.RunPython(grant, migrations.RunPython.noop)]
