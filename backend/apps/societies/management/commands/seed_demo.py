from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.accounts.models import User
from apps.gate.models import GateLog
from apps.passes.models import VisitorPass
from apps.societies.models import Flat, Society, Tower


class Command(BaseCommand):
    help = "Seed a demo society with one user per role (DEV ONLY)."

    def handle(self, *args, **opts):
        soc, _ = Society.objects.get_or_create(name="Green Meadows", defaults={"city": "Hyderabad"})
        flats = {}
        for t in ["Tower A", "Tower B", "Tower C"]:
            tower, _ = Tower.objects.get_or_create(society=soc, name=t)
            for n in ["101", "118", "207", "305", "402"]:
                flats[(t, n)], _ = Flat.objects.get_or_create(tower=tower, number=n, defaults={"floor": int(n[0])})

        mine = flats[("Tower B", "402")]
        users = [
            ("9000000001", "Anita Sharma", "resident", mine),
            ("9000000004", "Vikram Rao", "resident", flats[("Tower A", "118")]),
            ("9000000002", "Raju Singh", "guard", None),
            ("9000000003", "Meera Iyer", "admin", None),
        ]
        po, _ = User.objects.get_or_create(phone="9000000000", defaults={"name": "Platform Owner", "role": "superadmin"})
        po.set_unusable_password(); po.save()
        made = {}
        for phone, name, role, flat in users:
            u, _ = User.objects.get_or_create(phone=phone, defaults={"name": name, "role": role, "society": soc, "flat": flat})
            if role == "admin":
                u.permissions = ["registrations", "members", "logs"]
                u.designation = "Secretary"
                u.email, u.email_verified = "meera@example.com", True
            u.set_unusable_password(); u.save()
            made[role] = u

        if not GateLog.objects.exists():
            now = timezone.now()
            guard = made["guard"]
            rows = [
                ("Ravi Kumar", "Electrician", flats[("Tower B", "402")], "approved", 20),
                ("Swiggy delivery", "Delivery", flats[("Tower A", "118")], "leave_at_gate", 31),
                ("Priya Nair", "Guest", flats[("Tower C", "305")], "approved", 44),
                ("Unknown visitor", "Walk-in", flats[("Tower B", "207")], "denied", 70),
            ]
            for name, purpose, flat, st, mins in rows:
                GateLog.objects.create(society=soc, flat=flat, guard=guard, visitor_name=name, purpose=purpose, status=st,
                                       decided_at=now - timedelta(minutes=mins))
                GateLog.objects.filter(visitor_name=name).update(created_at=now - timedelta(minutes=mins))
            VisitorPass.objects.create(society=soc, flat=mine, created_by=made["resident"], visitor_name="Ravi Kumar",
                                       purpose="Electrician", valid_from=now - timedelta(hours=1),
                                       valid_to=now + timedelta(days=1), max_entries=2)
        self.stdout.write(self.style.SUCCESS("Seeded. Logins: resident 9000000001, guard 9000000002, admin 9000000003"))
