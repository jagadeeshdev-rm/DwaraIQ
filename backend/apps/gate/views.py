from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.accounts.permissions import has_perm, role_required
from apps.passes.models import VisitorPass
from apps.societies.models import Flat

from .models import GateLog


class LogSerializer(serializers.ModelSerializer):
    flat_label = serializers.CharField(source="flat.label", read_only=True)
    inside = serializers.BooleanField(read_only=True)

    class Meta:
        model = GateLog
        fields = ["id", "visitor_name", "purpose", "status", "flat_label", "created_at", "decided_at", "exit_at", "inside"]


def society_logs(user):
    qs = GateLog.objects.filter(society_id=user.society_id).select_related("flat__tower")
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


class Verify(APIView):
    """Guard enters a pass code. Face match (PhotoMatch) plugs in here in a later phase."""

    permission_classes = [role_required("guard")]

    class In(serializers.Serializer):
        pass_code = serializers.RegexField(r"^\d{6}$")

    def post(self, request):
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        now = timezone.now()
        with transaction.atomic():
            p = (
                VisitorPass.objects.select_for_update()
                .filter(
                    society_id=request.user.society_id, pass_code=s.validated_data["pass_code"],
                    status="active", valid_from__lte=now, valid_to__gte=now,
                )
                .select_related("flat__tower")
                .first()
            )
            if not p or p.entries_used >= p.max_entries:
                return Response({"detail": "Invalid, expired or used pass."}, status=404)
            p.entries_used += 1
            if p.entries_used >= p.max_entries:
                p.status = "used"
            p.save(update_fields=["entries_used", "status"])
            log = GateLog.objects.create(
                society_id=p.society_id, flat=p.flat, visitor_pass=p, guard=request.user,
                visitor_name=p.visitor_name, purpose=p.purpose, status="approved", decided_at=now,
            )
        return Response(LogSerializer(log).data, status=201)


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
        if u.role == "resident":
            week = logs.filter(created_at__gte=timezone.now() - timedelta(days=7)).count()
            active = VisitorPass.objects.filter(flat_id=u.flat_id, status="active", valid_to__gte=timezone.now()).count()
            items = [("Active passes", active), ("Visitors this week", week), ("Pending approvals", waiting), ("Inside now", inside.count())]
        elif u.role == "guard":
            items = [("Inside now", inside.count()), ("Entries today", today_logs.exclude(status="denied").count()),
                     ("Awaiting resident", waiting), ("Denied today", today_logs.filter(status="denied").count())]
        else:
            pending = (
                User.objects.filter(society_id=u.society_id, status="pending", role__in=["resident", "guard"]).count()
                if has_perm(u, "registrations") else None
            )
            items = [("Flats", Flat.objects.filter(tower__society_id=u.society_id).count())]
            if has_perm(u, "logs"):  # activity numbers need the "logs" permission
                items += [("Visitors today", today_logs.count()), ("Inside now", inside.count())]
            if pending is not None:
                items.append(("Pending registrations", pending))
        return Response([{"label": l, "value": v} for l, v in items])
