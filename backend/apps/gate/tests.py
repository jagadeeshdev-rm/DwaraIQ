from datetime import timedelta

from django.core.cache import cache
from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.societies.models import Flat, Society, Tower


def login(phone, role):
    c = APIClient()
    r = c.post("/api/v1/auth/otp/send", {"phone": phone, "role": role}, format="json")
    assert r.status_code == 200, r.content
    r = c.post("/api/v1/auth/otp/verify", {"phone": phone, "role": role, "otp": r.json()["dev_otp"]}, format="json")
    assert r.status_code == 200, r.content
    body = r.json()
    if body.get("mfa_required"):
        body = mfa_login(c, phone, body)
    c.credentials(HTTP_AUTHORIZATION="Bearer " + body["access"])
    return c


def next_code(user, secret):
    import time
    import pyotp
    step = max(user.totp_last_step + 1, int(time.time()) // 30)
    return pyotp.TOTP(secret).at(step * 30)


def mfa_login(c, phone, body):
    from apps.accounts import mfa
    tok = body["mfa_token"]
    user = User.objects.get(phone=phone)
    if not body["totp_enrolled"]:
        secret = c.post("/api/v1/auth/mfa/setup", {"mfa_token": tok}, format="json").json()["secret"]
        r = c.post("/api/v1/auth/mfa/enable", {"mfa_token": tok, "code": next_code(user, secret)}, format="json")
        assert r.status_code == 200, r.content
        return r.json()
    user.refresh_from_db()
    secret = mfa.decrypt_secret(user.totp_secret_enc)
    r = c.post("/api/v1/auth/mfa/verify", {"mfa_token": tok, "code": next_code(user, secret)}, format="json")
    assert r.status_code == 200, r.content
    return r.json()


class GateFlow(TestCase):
    def setUp(self):
        cache.clear()

    @classmethod
    def setUpTestData(cls):
        call_command("seed_demo", verbosity=0)

    def test_wrong_role_and_bad_otp(self):
        c = APIClient()
        self.assertEqual(c.post("/api/v1/auth/otp/send", {"phone": "9000000001", "role": "guard"}, format="json").status_code, 404)
        c.post("/api/v1/auth/otp/send", {"phone": "9000000001", "role": "resident"}, format="json")
        r = c.post("/api/v1/auth/otp/verify", {"phone": "9000000001", "role": "resident", "otp": "000000"}, format="json")
        self.assertIn(r.status_code, (400,))

    def test_requires_auth(self):
        self.assertEqual(APIClient().get("/api/v1/stats").status_code, 401)

    def test_otp_single_use(self):
        c = APIClient()
        otp = c.post("/api/v1/auth/otp/send", {"phone": "9000000001", "role": "resident"}, format="json").json()["dev_otp"]
        body = {"phone": "9000000001", "role": "resident", "otp": otp}
        self.assertEqual(c.post("/api/v1/auth/otp/verify", body, format="json").status_code, 200)
        self.assertEqual(c.post("/api/v1/auth/otp/verify", body, format="json").status_code, 400)

    def test_pass_verify_and_walkin_flow(self):
        res, guard = login("9000000001", "resident"), login("9000000002", "guard")
        now = timezone.now()
        r = res.post("/api/v1/passes", {"visitor_name": "Sunil", "purpose": "Guest",
                     "valid_from": now.isoformat(), "valid_to": (now + timedelta(hours=3)).isoformat(), "max_entries": 1}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        code = r.json()["pass_code"]
        self.assertEqual(guard.post("/api/v1/gate/verify", {"pass_code": code}, format="json").status_code, 201)
        # single-entry pass cannot be reused
        self.assertEqual(guard.post("/api/v1/gate/verify", {"pass_code": code}, format="json").status_code, 404)
        # guard cannot create passes
        self.assertEqual(guard.post("/api/v1/passes", {}, format="json").status_code, 403)

        flat = Flat.objects.get(number="402", tower__name="Tower B")
        w = guard.post("/api/v1/gate/requests", {"flat_id": flat.id, "visitor_name": "Courier", "purpose": "Delivery"}, format="json")
        self.assertEqual(w.status_code, 201)
        lid = w.json()["id"]
        other = login("9000000004", "resident")  # different flat
        self.assertEqual(other.post(f"/api/v1/gate/requests/{lid}/decision", {"decision": "approve"}, format="json").status_code, 404)
        self.assertEqual(res.post(f"/api/v1/gate/requests/{lid}/decision", {"decision": "approve"}, format="json").status_code, 200)
        self.assertEqual(res.post(f"/api/v1/gate/requests/{lid}/decision", {"decision": "deny"}, format="json").status_code, 409)
        self.assertEqual(guard.post(f"/api/v1/gate/logs/{lid}/exit").status_code, 200)

    def test_relative_can_come_and_go_for_the_whole_stay(self):
        res, guard = login("9000000001", "resident"), login("9000000002", "guard")

        def create(days):
            until = (timezone.now() + timedelta(days=days)).isoformat()
            return res.post("/api/v1/passes", {"visitor_name": "Lakshmi", "purpose": "Relative", "valid_to": until}, format="json")

        self.assertEqual(create(181).status_code, 400)
        r = create(30)
        self.assertEqual(r.status_code, 201, r.content)
        body = {"pass_id": r.json()["id"]}

        first = guard.post("/api/v1/gate/verify", body, format="json")
        self.assertEqual(first.status_code, 201, first.content)
        self.assertEqual(guard.post("/api/v1/gate/verify", body, format="json").status_code, 409)  # already inside
        self.assertEqual(guard.post(f"/api/v1/gate/logs/{first.json()['id']}/exit").status_code, 200)
        self.assertEqual(guard.post("/api/v1/gate/verify", body, format="json").status_code, 201)

    def test_extension_quick_visits_and_group_lead(self):
        from apps.gate.models import GateLog

        res, guard = login("9000000001", "resident"), login("9000000002", "guard")
        until = (timezone.now() + timedelta(hours=2)).isoformat()

        def create(**body):
            return res.post("/api/v1/passes", {"visitor_name": "Ravi", **body}, format="json")

        def admit(pid):
            return guard.post("/api/v1/gate/verify", {"pass_id": pid}, format="json")

        # delivery and cab need no time period
        for purpose in ["Delivery", "Cab"]:
            self.assertEqual(create(purpose=purpose).status_code, 201)

        # a group needs the lead's mobile, and everyone is entered under the lead
        self.assertEqual(create(purpose="Guest", valid_to=until, max_entries=3).status_code, 400)
        self.assertEqual(create(purpose="Guest", valid_to=until, max_entries=101).status_code, 400)
        r = create(purpose="Guest", valid_to=until, max_entries=3, visitor_phone="9812345678", extension_minutes=60)
        self.assertEqual(r.status_code, 201, r.content)
        pid = r.json()["id"]
        first, second = admit(pid).json(), admit(pid).json()
        self.assertEqual([first["visitor_name"], second["visitor_name"]], ["Ravi", "Ravi +1"])

        # extension given up front is added after the period
        due = parse_datetime(first["exit_due"])
        self.assertEqual(due - parse_datetime(r.json()["valid_to"]), timedelta(hours=1))

        # extending one member moves the whole group, and only the flat's own resident can
        other = login("9000000004", "resident")
        url = f"/api/v1/gate/logs/{second['id']}/extend"
        self.assertEqual(other.post(url, {"minutes": 30}, format="json").status_code, 404)
        self.assertEqual(guard.post(url, {"minutes": 30}, format="json").status_code, 403)
        self.assertEqual(res.post(url, {"minutes": 30}, format="json").status_code, 200)
        dues = set(GateLog.objects.filter(visitor_pass_id=pid).values_list("exit_due", flat=True))
        self.assertEqual(dues, {due + timedelta(minutes=30)})

    def test_limits_state_and_record_retention(self):
        from apps.gate.models import GateLog
        from apps.passes.models import VisitorPass

        res, guard = login("9000000001", "resident"), login("9000000002", "guard")

        def create(hours=2, **body):
            until = (timezone.now() + timedelta(hours=hours)).isoformat()
            return res.post("/api/v1/passes", {"visitor_name": "Meena", "purpose": "Guest", "valid_to": until, **body}, format="json")

        def state(pid):
            return next((x["state"] for x in res.get("/api/v1/passes").json() if x["id"] == pid), None)

        self.assertEqual(create(hours=25).status_code, 400)
        self.assertEqual(create(extension_minutes=24 * 60 + 1).status_code, 400)
        self.assertEqual(create(purpose="Cab", max_entries=5).json()["max_entries"], 1)

        pid = create(extension_minutes=23 * 60).json()["id"]
        self.assertEqual(state(pid), "Active")
        log = guard.post("/api/v1/gate/verify", {"pass_id": pid}, format="json").json()
        self.assertEqual(state(pid), "Inside")

        # 23 h given up front leaves 1 h
        url = f"/api/v1/gate/logs/{log['id']}/extend"
        self.assertEqual(res.post(url, {"minutes": 90}, format="json").status_code, 400)
        self.assertEqual(res.post(url, {"minutes": 60}, format="json").status_code, 200)
        self.assertEqual(res.post(url, {"minutes": 15}, format="json").status_code, 400)

        GateLog.objects.filter(pk=log["id"]).update(exit_due=timezone.now() - timedelta(minutes=1))
        self.assertEqual(state(pid), "Overstaying")

        # kept while someone is inside, deleted 30 days after it ended once they have left
        VisitorPass.objects.filter(pk=pid).update(valid_to=timezone.now() - timedelta(days=31))
        self.assertEqual(state(pid), "Overstaying")
        guard.post(f"/api/v1/gate/logs/{log['id']}/exit")
        self.assertIsNone(state(pid))
        self.assertFalse(VisitorPass.objects.filter(pk=pid).exists())
        self.assertTrue(GateLog.objects.filter(pk=log["id"]).exists())

        recent = create().json()["id"]
        VisitorPass.objects.filter(pk=recent).update(valid_to=timezone.now() - timedelta(days=29))
        self.assertEqual(state(recent), "Expired")

    def test_relative_extension_is_in_days_up_to_180(self):
        from apps.passes.models import VisitorPass

        res, guard = login("9000000001", "resident"), login("9000000002", "guard")
        day = 24 * 60

        def create(extension):
            until = (timezone.now() + timedelta(days=30)).isoformat()
            return res.post("/api/v1/passes", {"visitor_name": "Lakshmi", "purpose": "Relative",
                            "valid_to": until, "extension_minutes": extension}, format="json")

        self.assertEqual(create(181 * day).status_code, 400)
        r = create(170 * day)
        self.assertEqual(r.status_code, 201, r.content)
        pid = r.json()["id"]
        log = guard.post("/api/v1/gate/verify", {"pass_id": pid}, format="json").json()
        url = f"/api/v1/gate/logs/{log['id']}/extend"
        self.assertEqual(res.post(url, {"minutes": 11 * day}, format="json").status_code, 400)
        self.assertEqual(res.post(url, {"minutes": 10 * day}, format="json").status_code, 200)
        guard.post(f"/api/v1/gate/logs/{log['id']}/exit")

        # months past valid_to but inside the extension: still admitted, and not purged
        VisitorPass.objects.filter(pk=pid).update(valid_to=timezone.now() - timedelta(days=100))
        row = next(x for x in res.get("/api/v1/passes").json() if x["id"] == pid)
        self.assertEqual(row["status"], "active")
        self.assertIn(pid, [x["id"] for x in guard.get("/api/v1/gate/expected").json()])
        self.assertEqual(guard.post("/api/v1/gate/verify", {"pass_id": pid}, format="json").status_code, 201)

    def test_service_visit_needs_code_and_stay_counts_from_entry(self):
        from apps.gate.models import GateLog

        res, guard = login("9000000001", "resident"), login("9000000002", "guard")
        body = {"visitor_name": "Mohan", "purpose": "Plumber", "visitor_phone": "9812345678"}
        self.assertEqual(res.post("/api/v1/passes", {**body, "visitor_phone": ""}, format="json").status_code, 400)
        self.assertEqual(res.post("/api/v1/passes", {**body, "stay_minutes": 25 * 60}, format="json").status_code, 400)
        # guests still have to say how long
        self.assertEqual(res.post("/api/v1/passes", {"visitor_name": "Anu", "purpose": "Guest"}, format="json").status_code, 400)

        r = res.post("/api/v1/passes", body, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        pid, code = r.json()["id"], r.json()["pass_code"]
        self.assertEqual(r.json()["stay_minutes"], 180)
        window = parse_datetime(r.json()["valid_to"]) - parse_datetime(r.json()["valid_from"])
        self.assertEqual(window, timedelta(hours=12))

        row = next(x for x in guard.get("/api/v1/gate/expected").json() if x["id"] == pid)
        self.assertNotIn("pass_code", row)
        self.assertEqual(res.get("/api/v1/gate/expected").status_code, 403)

        def verify(**data):
            return guard.post("/api/v1/gate/verify", data, format="json")

        self.assertEqual(verify().status_code, 400)
        self.assertEqual(verify(pass_id=pid).status_code, 403)  # no code, no entry
        wrong = "000000" if code != "000000" else "111111"
        self.assertEqual(verify(pass_id=pid, pass_code=wrong).status_code, 404)
        ok = verify(pass_id=pid, pass_code=code)
        self.assertEqual(ok.status_code, 201, ok.content)
        self.assertEqual(verify(pass_code=code).status_code, 404)  # single entry

        log = GateLog.objects.get(pk=ok.json()["id"])
        self.assertEqual(log.exit_due - log.decided_at, timedelta(hours=3))
        self.assertFalse(log.overdue)
        GateLog.objects.filter(pk=log.pk).update(exit_due=timezone.now() - timedelta(minutes=1))
        rows = {x["id"]: x["overdue"] for x in guard.get("/api/v1/muster").json()}
        self.assertTrue(rows[log.pk])

        # announced for later: listed, but the code does not work yet
        later = {**body, "valid_from": (timezone.now() + timedelta(hours=2)).isoformat()}
        r = res.post("/api/v1/passes", later, format="json").json()
        self.assertIn(r["id"], [x["id"] for x in guard.get("/api/v1/gate/expected").json()])
        self.assertEqual(verify(pass_code=r["pass_code"]).status_code, 404)

    def test_expired_pass_listed_as_expired(self):
        from apps.passes.models import VisitorPass

        res = login("9000000001", "resident")
        p = VisitorPass.objects.get(visitor_name="Ravi Kumar")
        VisitorPass.objects.filter(pk=p.pk).update(valid_to=timezone.now() - timedelta(minutes=1))
        rows = {r["id"]: r for r in res.get("/api/v1/passes").json()}
        self.assertEqual(rows[p.pk]["status"], "expired")

    def test_overstay_flag(self):
        from apps.gate.models import GateLog
        from apps.passes.models import VisitorPass

        guard = login("9000000002", "guard")
        flat = Flat.objects.get(number="402", tower__name="Tower B")
        GateLog.objects.all().delete()
        long_ago = timezone.now() - timedelta(hours=5)

        def log(name, **kw):
            fields = {"society_id": flat.tower.society_id, "flat": flat, "status": "approved", "decided_at": long_ago}
            return GateLog.objects.create(visitor_name=name, **{**fields, **kw})

        log("late walk-in")
        log("fresh walk-in", decided_at=timezone.now())
        log("left", exit_at=timezone.now())
        log("waiting", status="waiting", decided_at=None)
        p = VisitorPass.objects.get(visitor_name="Ravi Kumar")  # still valid
        log("within pass", visitor_pass=p)

        rows = {r["visitor_name"]: r["overdue"] for r in guard.get("/api/v1/muster").json()}
        self.assertEqual(rows, {"late walk-in": True, "fresh walk-in": False, "within pass": False})
        stats = {s["label"]: s["value"] for s in guard.get("/api/v1/stats").json()}
        self.assertEqual(stats["Overstaying"], 1)

        VisitorPass.objects.filter(pk=p.pk).update(valid_to=timezone.now() - timedelta(minutes=1))
        stats = {s["label"]: s["value"] for s in guard.get("/api/v1/stats").json()}
        self.assertEqual(stats["Overstaying"], 2)

    def test_tenant_isolation(self):
        other_soc = Society.objects.create(name="Other")
        t = Tower.objects.create(society=other_soc, name="X")
        f = Flat.objects.create(tower=t, number="1")
        guard = login("9000000002", "guard")
        r = guard.post("/api/v1/gate/requests", {"flat_id": f.id, "visitor_name": "x"}, format="json")
        self.assertEqual(r.status_code, 404)
        flats = guard.get("/api/v1/flats").json()
        self.assertNotIn(f.id, [x["id"] for x in flats])


class RegistrationFlow(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_demo", verbosity=0)

    def setUp(self):
        cache.clear()
        self.soc = Society.objects.get(name="Green Meadows")
        self.flat = Flat.objects.filter(tower__society=self.soc).first()

    def reg(self, **kw):
        body = {"name": "New Person", "phone": "9111111111", "role": "resident", "society_id": self.soc.id, "flat_id": self.flat.id}
        body.update(kw)
        return APIClient().post("/api/v1/auth/register", body, format="json")

    def test_resident_register_approve_login(self):
        self.assertEqual(self.reg().status_code, 201)
        c = APIClient()
        # pending: cannot get OTP
        r = c.post("/api/v1/auth/otp/send", {"phone": "9111111111", "role": "resident"}, format="json")
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.json()["code"], "pending")
        # duplicate register
        self.assertEqual(self.reg().status_code, 409)
        # admin sees and approves
        admin = login("9000000003", "admin")
        pend = admin.get("/api/v1/admin/registrations?status=pending").json()
        self.assertEqual([p["phone"] for p in pend], ["9111111111"])
        uid = pend[0]["id"]
        self.assertEqual(admin.post(f"/api/v1/admin/registrations/{uid}/decision", {"decision": "approve"}, format="json").status_code, 200)
        # now login works
        res = login("9111111111", "resident")
        self.assertEqual(res.get("/api/v1/me").json()["status"], "approved")

    def test_guard_register_and_reject(self):
        self.assertEqual(self.reg(phone="9222222222", role="guard", flat_id=None).status_code, 201)
        admin = login("9000000003", "admin")
        uid = admin.get("/api/v1/admin/registrations?status=pending").json()[0]["id"]
        admin.post(f"/api/v1/admin/registrations/{uid}/decision", {"decision": "reject"}, format="json")
        r = APIClient().post("/api/v1/auth/otp/send", {"phone": "9222222222", "role": "guard"}, format="json")
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.json()["code"], "rejected")

    def test_cannot_self_register_admin_or_wrong_flat(self):
        self.assertEqual(self.reg(role="admin").status_code, 400)
        other = Society.objects.create(name="Other")
        t = Tower.objects.create(society=other, name="Z")
        f = Flat.objects.create(tower=t, number="9")
        self.assertEqual(self.reg(flat_id=f.id).status_code, 400)
        self.assertEqual(self.reg(flat_id=None).status_code, 400)

    def test_only_admin_can_review_and_tenant_scoped(self):
        self.reg()
        uid = User.objects.get(phone="9111111111").id
        res = login("9000000001", "resident")
        self.assertEqual(res.post(f"/api/v1/admin/registrations/{uid}/decision", {"decision": "approve"}, format="json").status_code, 403)
        self.assertEqual(res.get("/api/v1/admin/registrations").status_code, 403)
        # admin of a different society cannot touch it
        other = Society.objects.create(name="Other2")
        User.objects.create_user(phone="9333333333", name="Other Admin", role="admin", society=other, permissions=["registrations", "members", "logs"])
        oa = login("9333333333", "admin")
        self.assertEqual(oa.post(f"/api/v1/admin/registrations/{uid}/decision", {"decision": "approve"}, format="json").status_code, 404)

    def test_pending_token_is_useless(self):
        self.reg()
        u = User.objects.get(phone="9111111111")
        from rest_framework_simplejwt.tokens import RefreshToken
        c = APIClient()
        c.credentials(HTTP_AUTHORIZATION="Bearer " + str(RefreshToken.for_user(u).access_token))
        self.assertEqual(c.get("/api/v1/stats").status_code, 403)


class AdminPermissionFlow(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_demo", verbosity=0)

    def setUp(self):
        cache.clear()
        self.soc = Society.objects.get(name="Green Meadows")

    def reg_admin(self, **kw):
        body = {"name": "New Admin", "phone": "9444444444", "role": "admin", "society_id": self.soc.id,
                "designation": "Treasurer", "requested_permissions": ["logs", "registrations"], "email": "treasurer@example.com"}
        body.update(kw)
        return APIClient().post("/api/v1/auth/register", body, format="json")

    def approve_in_django_admin(self, grant=True):
        from django.contrib.admin.sites import site
        from django.test import RequestFactory
        su = User.objects.create_superuser(phone="9999999999", name="Owner")
        req = RequestFactory().post("/")
        req.user = su
        req._messages = type("M", (), {"add": lambda *a, **k: None})()
        ua = site._registry[User]
        qs = User.objects.filter(phone="9444444444")
        qs.update(email_verified=True)
        (ua.approve_grant_requested if grant else ua.approve_no_permissions)(req, qs)

    def test_admin_register_requires_designation_and_permissions(self):
        self.assertEqual(self.reg_admin(designation=None).status_code, 400)
        self.assertEqual(self.reg_admin(requested_permissions=[]).status_code, 400)
        self.assertEqual(self.reg_admin(requested_permissions=["superuser"]).status_code, 400)
        self.assertEqual(self.reg_admin().status_code, 201)
        u = User.objects.get(phone="9444444444")
        self.assertEqual((u.status, u.role, u.permissions), ("pending", "admin", []))
        self.assertEqual(u.requested_permissions, ["logs", "registrations"])

    def test_pending_admin_cannot_login_and_society_admin_cannot_approve_admins(self):
        self.reg_admin()
        User.objects.filter(phone="9444444444").update(email_verified=True)
        r = APIClient().post("/api/v1/auth/otp/send", {"phone": "9444444444", "role": "admin"}, format="json")
        self.assertEqual(r.status_code, 403)
        self.assertIn("platform team", r.json()["detail"])
        existing = login("9000000003", "admin")  # has all perms
        uid = User.objects.get(phone="9444444444").id
        self.assertEqual(existing.post(f"/api/v1/admin/registrations/{uid}/decision", {"decision": "approve"}, format="json").status_code, 404)

    def test_super_admin_approval_grants_requested_permissions_only(self):
        self.reg_admin()
        self.approve_in_django_admin()
        a = login("9444444444", "admin")
        self.assertEqual(sorted(a.get("/api/v1/me").json()["permissions"]), ["logs", "registrations"])
        self.assertEqual(a.get("/api/v1/gate/logs").status_code, 200)
        self.assertEqual(a.get("/api/v1/admin/registrations?status=pending").status_code, 200)
        # "members" not granted: full directory blocked
        self.assertEqual(a.get("/api/v1/admin/registrations").status_code, 403)

    def test_admin_without_permission_is_blocked(self):
        self.reg_admin(requested_permissions=["members"])
        self.approve_in_django_admin()
        a = login("9444444444", "admin")
        self.assertEqual(a.get("/api/v1/gate/logs").status_code, 403)
        self.assertEqual(a.get("/api/v1/muster").status_code, 403)
        self.assertEqual(a.get("/api/v1/admin/registrations?status=pending").status_code, 403)
        labels = [x["label"] for x in a.get("/api/v1/stats").json()]
        self.assertEqual(labels, ["Flats"])  # no activity numbers without "logs"

    def test_approve_without_permissions(self):
        self.reg_admin()
        self.approve_in_django_admin(grant=False)
        a = login("9444444444", "admin")
        self.assertEqual(a.get("/api/v1/gate/logs").status_code, 403)

    def test_permission_options_public(self):
        r = APIClient().get("/api/v1/public/permissions").json()
        self.assertEqual({p["code"] for p in r["permissions"]}, {"registrations", "members", "logs"})


class SuperAdminFlow(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_demo", verbosity=0)

    def setUp(self):
        cache.clear()
        self.soc = Society.objects.get(name="Green Meadows")
        APIClient().post("/api/v1/auth/register", {
            "name": "Pending Admin", "phone": "9777777777", "role": "admin", "society_id": self.soc.id,
            "designation": "Secretary", "requested_permissions": ["logs", "members", "registrations"],
            "email": "sec@example.com"}, format="json")
        User.objects.filter(phone="9777777777").update(email_verified=True)
        self.uid = User.objects.get(phone="9777777777").id

    def test_superadmin_login_and_list(self):
        sa = login("9000000000", "superadmin")
        r = sa.get("/api/v1/superadmin/admins?status=pending").json()
        self.assertEqual([a["phone"] for a in r["admins"]], ["9777777777"])
        self.assertEqual(r["admins"][0]["society"], "Green Meadows")
        self.assertEqual(len(r["permission_options"]), 3)

    def test_approve_with_chosen_permissions_then_update(self):
        sa = login("9000000000", "superadmin")
        r = sa.post(f"/api/v1/superadmin/admins/{self.uid}/decision", {"decision": "approve", "permissions": ["logs"]}, format="json")
        self.assertEqual(r.json()["permissions"], ["logs"])  # granted less than requested
        a = login("9777777777", "admin")
        self.assertEqual(a.get("/api/v1/gate/logs").status_code, 200)
        self.assertEqual(a.get("/api/v1/admin/registrations?status=pending").status_code, 403)
        sa.post(f"/api/v1/superadmin/admins/{self.uid}/decision", {"decision": "update", "permissions": ["logs", "registrations"]}, format="json")
        self.assertEqual(a.get("/api/v1/admin/registrations?status=pending").status_code, 200)

    def test_reject_clears_permissions_and_blocks_login(self):
        sa = login("9000000000", "superadmin")
        sa.post(f"/api/v1/superadmin/admins/{self.uid}/decision", {"decision": "reject"}, format="json")
        r = APIClient().post("/api/v1/auth/otp/send", {"phone": "9777777777", "role": "admin"}, format="json")
        self.assertEqual(r.status_code, 403)

    def test_invalid_permission_rejected_and_update_needs_approval(self):
        sa = login("9000000000", "superadmin")
        self.assertEqual(sa.post(f"/api/v1/superadmin/admins/{self.uid}/decision", {"decision": "approve", "permissions": ["root"]}, format="json").status_code, 400)
        self.assertEqual(sa.post(f"/api/v1/superadmin/admins/{self.uid}/decision", {"decision": "update", "permissions": ["logs"]}, format="json").status_code, 409)

    def test_nobody_else_can_use_superadmin_api(self):
        for phone, role in [("9000000003", "admin"), ("9000000002", "guard"), ("9000000001", "resident")]:
            c = login(phone, role)
            self.assertEqual(c.get("/api/v1/superadmin/admins").status_code, 403)
            self.assertEqual(c.post(f"/api/v1/superadmin/admins/{self.uid}/decision", {"decision": "approve"}, format="json").status_code, 403)
        self.assertEqual(APIClient().get("/api/v1/superadmin/admins").status_code, 401)

    def test_superadmin_cannot_self_register_and_wrong_role_login(self):
        r = APIClient().post("/api/v1/auth/register", {"name": "Evil", "phone": "9888888888", "role": "superadmin", "society_id": self.soc.id}, format="json")
        self.assertEqual(r.status_code, 400)
        r = APIClient().post("/api/v1/auth/otp/send", {"phone": "9000000000", "role": "admin"}, format="json")
        self.assertEqual(r.status_code, 404)

    def test_superadmin_has_no_society_data_access(self):
        sa = login("9000000000", "superadmin")
        self.assertEqual(sa.get("/api/v1/gate/logs").status_code, 403)
        self.assertEqual(sa.get("/api/v1/stats").status_code, 403)


class EmailAndMfa(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_demo", verbosity=0)

    def setUp(self):
        cache.clear()
        self.soc = Society.objects.get(name="Green Meadows")

    def reg(self, **kw):
        body = {"name": "Mail Admin", "phone": "9123456789", "role": "admin", "society_id": self.soc.id,
                "designation": "President", "requested_permissions": ["logs"], "email": "Pres@Example.com"}
        body.update(kw)
        return APIClient().post("/api/v1/auth/register", body, format="json")

    def test_admin_requires_valid_email_and_it_is_normalised(self):
        self.assertEqual(self.reg(email=None).status_code, 400)
        self.assertEqual(self.reg(email="not-an-email").status_code, 400)
        r = self.reg()
        self.assertEqual(r.status_code, 201)
        self.assertTrue(r.json()["email_verification_required"])
        self.assertEqual(User.objects.get(phone="9123456789").email, "pres@example.com")

    def test_email_code_flow_and_super_admin_cannot_approve_unverified(self):
        from django.core import mail
        r = self.reg().json()
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn(r["dev_email_code"], mail.outbox[0].body)
        uid = User.objects.get(phone="9123456789").id
        sa = login("9000000000", "superadmin")
        ap = sa.post(f"/api/v1/superadmin/admins/{uid}/decision", {"decision": "approve"}, format="json")
        self.assertEqual(ap.status_code, 409)  # email not verified
        # wrong code then right code
        c = APIClient()
        self.assertEqual(c.post("/api/v1/auth/register/verify-email", {"phone": "9123456789", "code": "000000"}, format="json").status_code, 400)
        ok = c.post("/api/v1/auth/register/verify-email", {"phone": "9123456789", "code": r["dev_email_code"]}, format="json")
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(sa.post(f"/api/v1/superadmin/admins/{uid}/decision", {"decision": "approve"}, format="json").status_code, 200)
        self.assertGreaterEqual(len(mail.outbox), 2)  # approval notice sent

    def test_duplicate_email_and_resend_and_code_expiry_and_lockout(self):
        self.assertEqual(self.reg().status_code, 201)
        self.assertEqual(self.reg(phone="9123456780").status_code, 409)  # same email, other phone
        r = APIClient().post("/api/v1/auth/register/resend-email", {"phone": "9123456789"}, format="json").json()
        code = r["dev_email_code"]
        # old code dead after resend, five wrong tries burn the code
        for _ in range(5):
            APIClient().post("/api/v1/auth/register/verify-email", {"phone": "9123456789", "code": "111111"}, format="json")
        self.assertEqual(APIClient().post("/api/v1/auth/register/verify-email", {"phone": "9123456789", "code": code}, format="json").status_code, 400)
        # unknown phone gives the same generic answer
        self.assertEqual(APIClient().post("/api/v1/auth/register/resend-email", {"phone": "9000099999"}, format="json").status_code, 200)

    def test_unverified_admin_login_message(self):
        self.reg()
        r = APIClient().post("/api/v1/auth/otp/send", {"phone": "9123456789", "role": "admin"}, format="json")
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.json()["code"], "email_unverified")

    def test_super_admin_otp_alone_gives_no_token(self):
        c = APIClient()
        otp = c.post("/api/v1/auth/otp/send", {"phone": "9000000000", "role": "superadmin"}, format="json").json()["dev_otp"]
        r = c.post("/api/v1/auth/otp/verify", {"phone": "9000000000", "role": "superadmin", "otp": otp}, format="json").json()
        self.assertTrue(r["mfa_required"])
        self.assertNotIn("access", r)
        self.assertNotIn("refresh", r)

    def test_mfa_enroll_then_login_with_code_and_replay_blocked(self):
        from apps.accounts import mfa
        sa = login("9000000000", "superadmin")  # enrols on first use
        self.assertEqual(sa.get("/api/v1/superadmin/admins").status_code, 200)
        u = User.objects.get(phone="9000000000")
        self.assertTrue(u.totp_enabled)
        self.assertNotIn("totp", u.totp_secret_enc.lower()[:0])
        secret = mfa.decrypt_secret(u.totp_secret_enc)
        self.assertNotEqual(u.totp_secret_enc, secret)  # encrypted at rest
        # second login with a fresh code works; replaying the same code fails
        c = APIClient()
        otp = c.post("/api/v1/auth/otp/send", {"phone": "9000000000", "role": "superadmin"}, format="json").json()["dev_otp"]
        body = c.post("/api/v1/auth/otp/verify", {"phone": "9000000000", "role": "superadmin", "otp": otp}, format="json").json()
        u.refresh_from_db()
        code = next_code(u, secret)
        self.assertEqual(c.post("/api/v1/auth/mfa/verify", {"mfa_token": body["mfa_token"], "code": code}, format="json").status_code, 200)
        self.assertEqual(c.post("/api/v1/auth/mfa/verify", {"mfa_token": body["mfa_token"], "code": code}, format="json").status_code, 400)

    def test_mfa_lockout_and_bad_token(self):
        login("9000000000", "superadmin")
        c = APIClient()
        otp = c.post("/api/v1/auth/otp/send", {"phone": "9000000000", "role": "superadmin"}, format="json").json()["dev_otp"]
        tok = c.post("/api/v1/auth/otp/verify", {"phone": "9000000000", "role": "superadmin", "otp": otp}, format="json").json()["mfa_token"]
        codes = [c.post("/api/v1/auth/mfa/verify", {"mfa_token": tok, "code": "000000"}, format="json").status_code for _ in range(6)]
        self.assertEqual(codes[:5], [400] * 5)
        self.assertEqual(codes[5], 429)  # locked after 5 failures
        self.assertEqual(c.post("/api/v1/auth/mfa/verify", {"mfa_token": "garbage", "code": "123456"}, format="json").status_code, 400)

    def test_recovery_code_works_once(self):
        c = APIClient()
        otp = c.post("/api/v1/auth/otp/send", {"phone": "9000000000", "role": "superadmin"}, format="json").json()["dev_otp"]
        body = c.post("/api/v1/auth/otp/verify", {"phone": "9000000000", "role": "superadmin", "otp": otp}, format="json").json()
        enrolled = mfa_login(c, "9000000000", body)
        rc = enrolled["recovery_codes"]
        self.assertEqual(len(rc), 8)

        def fresh_token():
            o = c.post("/api/v1/auth/otp/send", {"phone": "9000000000", "role": "superadmin"}, format="json").json()["dev_otp"]
            return c.post("/api/v1/auth/otp/verify", {"phone": "9000000000", "role": "superadmin", "otp": o}, format="json").json()["mfa_token"]

        r = c.post("/api/v1/auth/mfa/verify", {"mfa_token": fresh_token(), "recovery_code": rc[0]}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["recovery_codes_left"], 7)
        r = c.post("/api/v1/auth/mfa/verify", {"mfa_token": fresh_token(), "recovery_code": rc[0]}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_setup_blocked_once_enabled(self):
        login("9000000000", "superadmin")
        c = APIClient()
        otp = c.post("/api/v1/auth/otp/send", {"phone": "9000000000", "role": "superadmin"}, format="json").json()["dev_otp"]
        tok = c.post("/api/v1/auth/otp/verify", {"phone": "9000000000", "role": "superadmin", "otp": otp}, format="json").json()["mfa_token"]
        self.assertEqual(c.post("/api/v1/auth/mfa/setup", {"mfa_token": tok}, format="json").status_code, 409)  # cannot swap the secret


class SuperAdminRegisterFlow(TestCase):
    def setUp(self):
        cache.clear()

    def reg(self, **kw):
        body = {"name": "Owner Two", "phone": "9888800001", "email": "Owner2@Example.com", "setup_key": "dwaraiq-dev-setup"}
        body.update(kw)
        return APIClient().post("/api/v1/auth/register/superadmin", body, format="json")

    def test_wrong_key_rejected_right_key_creates_and_needs_2fa(self):
        self.assertEqual(self.reg(setup_key="nope").status_code, 403)
        self.assertFalse(User.objects.filter(phone="9888800001").exists())
        self.assertEqual(self.reg().status_code, 201)
        u = User.objects.get(phone="9888800001")
        self.assertEqual((u.role, u.email, u.totp_enabled), ("superadmin", "owner2@example.com", False))
        c = login("9888800001", "superadmin")  # enrols 2FA on first login
        self.assertEqual(c.get("/api/v1/superadmin/admins").status_code, 200)

    def test_duplicates_and_disabled(self):
        self.assertEqual(self.reg().status_code, 201)
        self.assertEqual(self.reg().status_code, 409)
        with self.settings(SUPERADMIN_SETUP_KEY=""):
            self.assertEqual(self.reg(phone="9888800002", email="x@example.com").status_code, 403)
