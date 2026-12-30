from django.db import migrations


def one_person(apps, schema_editor):
    # Relative passes used to store 1000 to mean "unlimited entries". The field is now the group size.
    apps.get_model("passes", "VisitorPass").objects.filter(purpose="Relative", max_entries=1000).update(max_entries=1)


class Migration(migrations.Migration):
    dependencies = [("passes", "0003_visitorpass_extension_minutes")]
    operations = [migrations.RunPython(one_person, migrations.RunPython.noop)]
