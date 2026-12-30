from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.accounts.permissions import has_perm, role_required
from apps.passes.models import (
    MAX_EXTENSION_MINUTES, QUICK_PURPOSES, RELATIVE, RELATIVE_MAX_EXTENSION_MINUTES, VisitorPass,
)
from apps.societies.models import Flat

from .models import WALKIN_STAY, GateLog, overdue_q


class LogSerializer(serializers.ModelSerializer):
    flat_label = serializers.CharField(source="flat.label", read_only=True)
    inside = serializers.BooleanField(read_only=True)
    overdue = serializers.BooleanField(read_only=True)

    class Meta:
        model = GateLog
        fields = ["id", "visitor_name", "purpose", "status", "flat_label", "created_at", "decided_at", "exit_at", "exit_due", "inside", "overdue"]


def society_logs(user):
    qs = GateLog.objects.filter(society_id=user.society_id).select_related("flat__tower", "visitor_pass")
    if user.role == "resident":
        qs = qs.filter(flat_id=user.flat_id)
    return qs


class LogList(APIView):
    permission_classes = [role_required("resident", "guard", "admin", perm="logs")]

    def get(self, request):
        qs = society_logs(request.user)
        if request.query_params.get("status"):
            qs = qs.filter(status=request.query_params["status"])
        return Response(LogSerializer(qs[:50], many=True).data)


class WalkInCreate(APIView):
    permission_classes = [role_required("guard")]

    class In(serializers.Serializer):
        flat_id = serializers.IntegerField()
        visitor_name = serializers.CharField(max_length=120)
        purpose = serializers.CharField(max_length=60, default="Guest")

    def post(self, request):
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        flat = Flat.objects.filter(pk=d["flat_id"], tower__society_id=request.user.society_id).first()
        if not flat:
            return Response({"detail": "Flat not found."}, status=404)
        log = GateLog.objects.create(
            society_id=request.user.society_id, flat=flat, guard=request.user,
            visitor_name=d["visitor_name"], purpose=d["purpose"], status="waiting",
        )
        return Response(LogSerializer(log).data, status=201)


class Decision(APIView):
    permission_classes = [role_required("resident")]

    class In(serializers.Serializer):
        decision = serializers.ChoiceField(["approve", "deny", "leave_at_gate"])

    def post(self, request, pk):
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        with transaction.atomic():
            log = (
                GateLog.objects.select_for_update()
                .filter(pk=pk, flat_id=request.user.flat_id, society_id=request.user.society_id)
                .first()
            )
            if not log:
                return Response({"detail": "Not found."}, status=404)
            if log.status != "waiting":
                return Response({"detail": "Already decided."}, status=409)
            log.status = {"approve": "approved", "deny": "denied", "leave_at_gate": "leave_at_gate"}[s.validated_data["decision"]]
            log.decided_by = request.user
            log.decided_at = timezone.now()
            log.save(update_fields=["status", "decided_by", "decided_at"])
        return Response(LogSerializer(log).data)


class Expected(APIView):
    """Passes residents have announced for the next 24 hours, so the guard can admit without a code."""

    permission_classes = [role_required("guard")]

    def get(self, request):
        now = timezone.now()
        qs = (
            VisitorPass.objects.filter(
                society_id=request.user.society_id, status="active",
                # Look back far enough to keep relatives who are in their extension.
                valid_to__gte=now - timedelta(minutes=RELATIVE_MAX_EXTENSION_MINUTES), valid_from__lte=now + timedelta(hours=24),
            )
            .select_related("flat__tower")
            .order_by("valid_from")
        )
        # pass_code is left out on purpose: the visitor is the one who should know it.
        return Response([
            {"id": p.id, "visitor_name": p.visitor_name, "visitor_phone": p.visitor_phone, "purpose": p.purpose,
             "flat_label": p.flat.label(), "valid_from": p.valid_from, "valid_to": p.valid_to,
             "early": p.valid_from > now, "stay_minutes": p.stay_minutes,
             "extension_minutes": p.extension_minutes, "max_entries": p.max_entries, "entries_used": p.entries_used}
            for p in [p for p in qs if p.entry_ends >= now][:200]
        ])


class Verify(APIView):
    """Guard admits by pass code, or by pass_id picked from the expected list.
    Service visits always need the code. Face match (PhotoMatch) plugs in here in a later phase."""

    permission_classes = [role_required("guard")]

    class In(serializers.Serializer):
        pass_code = serializers.RegexField(r"^\d{6}$", required=False)
        pass_id = serializers.IntegerField(required=False)

        def validate(self, a):
            if not a:
                raise serializers.ValidationError("Send pass_code or pass_id.")
            return a

    def post(self, request):
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        now = timezone.now()
        key = {"id" if k == "pass_id" else k: v for k, v in s.validated_data.items()}
        with transaction.atomic():
            p = (
                VisitorPass.objects.select_for_update()
                .filter(
                    society_id=request.user.society_id, **key,
                    status="active", valid_from__lte=now,
                )
                .select_related("flat__tower")
                .first()
            )
            if not p or p.entry_ends < now or (p.purpose != RELATIVE and p.entries_used >= p.max_entries):
                return Response({"detail": "Invalid, expired or used pass."}, status=404)
            if p.stay_minutes and "pass_code" not in s.validated_data:
                return Response({"detail": "Ask the service person for the code."}, status=403)
            if p.purpose == RELATIVE:
                # Reusable pass: cap how many of the group can be inside at the same time.
                inside = p.logs.filter(exit_at__isnull=True).count()
                if inside >= p.max_entries:
                    return Response({"detail": f"{p.visitor_name}'s group is already inside. Mark exit first."}, status=409)
                number = inside + 1
            else:
                p.entries_used += 1
                number = p.entries_used
                if p.entries_used >= p.max_entries:
                    p.status = "used"
                p.save(update_fields=["entries_used", "status"])
            if p.stay_minutes:
                exit_due = now + timedelta(minutes=p.stay_minutes) + p.extension
            elif p.purpose in QUICK_PURPOSES:
                exit_due = now + WALKIN_STAY
            else:
                exit_due = p.valid_to + p.extension
            log = GateLog.objects.create(
                society_id=p.society_id, flat=p.flat, visitor_pass=p, guard=request.user,
                # Everyone after the first person is entered under the lead's name.
                visitor_name=p.visitor_name if number == 1 else f"{p.visitor_name[:110]} +{number - 1}",
                purpose=p.purpose, status="approved", decided_at=now, exit_due=exit_due, extended_minutes=p.extension_minutes,
            )
        return Response(LogSerializer(log).data, status=201)


class Extend(APIView):
    """Resident gives a visitor who is inside more time. A group moves together."""

    permission_classes = [role_required("resident")]

    class In(serializers.Serializer):
        minutes = serializers.IntegerField(min_value=15, max_value=RELATIVE_MAX_EXTENSION_MINUTES)

    def post(self, request, pk):
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        inside = society_logs(request.user).filter(status__in=["approved", "leave_at_gate"], exit_at__isnull=True)
        log = inside.filter(pk=pk).first()
        if not log:
            return Response({"detail": "Not found."}, status=404)
        minutes = s.validated_data["minutes"]
        group = inside.filter(visitor_pass_id=log.visitor_pass_id) if log.visitor_pass_id else inside.filter(pk=pk)
        granted = max(g.extended_minutes for g in group)
        relative = bool(log.visitor_pass and log.visitor_pass.purpose == RELATIVE)
        cap, unit, size = (RELATIVE_MAX_EXTENSION_MINUTES, "days", 1440) if relative else (MAX_EXTENSION_MINUTES, "hours", 60)
        if granted + minutes > cap:
            left = round((cap - granted) / size, 2)
            return Response({"detail": f"Extension is limited to {cap // size} {unit}. {left:g} {unit} left."}, status=400)
        due = max(log.expected_exit, timezone.now()) + timedelta(minutes=minutes)
        group.update(exit_due=due, extended_minutes=granted + minutes)
        p = log.visitor_pass
        if p and p.purpose == RELATIVE:  # keep the pass working for the longer stay
            p.extension_minutes = max(p.extension_minutes, granted + minutes)
            p.save(update_fields=["extension_minutes"])
        log.refresh_from_db()
        return Response(LogSerializer(log).data)

class Exit(APIView):
    permission_classes = [role_required("guard")]

    def post(self, request, pk):
        log = GateLog.objects.filter(pk=pk, society_id=request.user.society_id, exit_at__isnull=True,
                                     status__in=["approved", "leave_at_gate"]).first()
        if not log:
            return Response({"detail": "Not found."}, status=404)
        log.exit_at = timezone.now()
        log.save(update_fields=["exit_at"])
        return Response(LogSerializer(log).data)


class Muster(APIView):
    permission_classes = [role_required("guard", "admin", perm="logs")]

    def get(self, request):
        qs = society_logs(request.user).filter(status__in=["approved", "leave_at_gate"], exit_at__isnull=True)
        return Response(LogSerializer(qs[:200], many=True).data)


class FlatList(APIView):
    permission_classes = [role_required("guard", "admin", perm="logs")]

    def get(self, request):
        flats = Flat.objects.filter(tower__society_id=request.user.society_id).select_related("tower").order_by("tower__name", "number")
        return Response([{"id": f.id, "label": f.label()} for f in flats])


class Stats(APIView):
    permission_classes = [role_required("resident", "guard", "admin")]

    def get(self, request):
        u = request.user
        today = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
        logs = society_logs(u)
        today_logs = logs.filter(created_at__gte=today)
        waiting = logs.filter(status="waiting").count()
        inside = logs.filter(status__in=["approved", "leave_at_gate"], exit_at__isnull=True)
        overstaying = logs.filter(overdue_q(timezone.now())).count()
        if u.role == "resident":
            week = logs.filter(created_at__gte=timezone.now() - timedelta(days=7)).count()
            now = timezone.now()
            active = sum(p.entry_ends >= now for p in VisitorPass.objects.filter(flat_id=u.flat_id, status="active"))
            items = [("Active passes", active), ("Visitors this week", week), ("Pending approvals", waiting), ("Inside now", inside.count()),
                     ("Overstaying", overstaying)]
        elif u.role == "guard":
            items = [("Inside now", inside.count()), ("Entries today", today_logs.exclude(status="denied").count()),
                     ("Awaiting resident", waiting), ("Denied today", today_logs.filter(status="denied").count()),
                     ("Overstaying", overstaying)]
        else:
            pending = (
                User.objects.filter(society_id=u.society_id, status="pending", role__in=["resident", "guard"]).count()
                if has_perm(u, "registrations") else None
            )
            items = [("Flats", Flat.objects.filter(tower__society_id=u.society_id).count())]
            if has_perm(u, "logs"):  # activity numbers need the "logs" permission
                items += [("Visitors today", today_logs.count()), ("Inside now", inside.count()), ("Overstaying", overstaying)]
            if pending is not None:
                items.append(("Pending registrations", pending))
        return Response([{"label": l, "value": v} for l, v in items])
