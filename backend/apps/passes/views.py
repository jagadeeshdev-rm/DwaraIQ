import re

from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import role_required
from apps.gate.models import GateLog

from .models import (
    MAX_ENTRIES, MAX_EXTENSION_MINUTES, MAX_VALID_PERIOD, QUICK_ENTRY_WINDOW, QUICK_PURPOSES, RELATIVE, RELATIVE_MAX_STAY,
    SERVICE_DEFAULT_STAY_MINUTES, SERVICE_ENTRY_WINDOW, SERVICE_MAX_STAY_MINUTES, SERVICE_SECTORS,
    RECORD_RETENTION, RELATIVE_MAX_EXTENSION_MINUTES, VisitorPass, new_code,
)


def purge_old_passes(society_id):
    """Drop pass records that ended over 30 days ago. Gate log entries stay (their pass link is cleared)."""
    still_inside = GateLog.objects.filter(exit_at__isnull=True, visitor_pass__isnull=False).values("visitor_pass_id")
    cutoff = timezone.now() - RECORD_RETENTION
    old = VisitorPass.objects.filter(society_id=society_id, valid_to__lt=cutoff).exclude(pk__in=still_inside)
    # A relative's extension can run for months past valid_to, so count from when the pass really ended.
    VisitorPass.objects.filter(pk__in=[p.pk for p in old if p.entry_ends < cutoff]).delete()


class PassSerializer(serializers.ModelSerializer):
    state = serializers.SerializerMethodField()
    flat_label = serializers.CharField(source="flat.label", read_only=True)
    max_entries = serializers.IntegerField(min_value=1, max_value=MAX_ENTRIES, required=False)
    extension_minutes = serializers.IntegerField(min_value=0, max_value=RELATIVE_MAX_EXTENSION_MINUTES, required=False)

    class Meta:
        model = VisitorPass
        fields = [
            "id", "visitor_name", "visitor_phone", "purpose", "valid_from", "valid_to", "stay_minutes",
            "extension_minutes", "max_entries", "entries_used", "pass_code", "status", "state", "flat_label", "created_at",
        ]
        read_only_fields = ["entries_used", "pass_code", "status", "created_at"]
        extra_kwargs = {"valid_from": {"required": False}, "valid_to": {"required": False}}

    def get_state(self, p):
        """What is happening with this pass right now, for the resident's list."""
        logs = list(p.logs.all())
        inside = [log for log in logs if log.inside]
        if inside:
            return "Overstaying" if any(log.overdue for log in inside) else "Inside"
        if p.status == "cancelled":
            return "Cancelled"
        if p.status == "used" or p.entry_ends < timezone.now():
            return "Completed" if logs else "Expired"
        if p.valid_from > timezone.now():
            return "Upcoming"
        return "Stepped out" if logs and p.purpose == RELATIVE else "Active"

    def validate(self, a):
        purpose = a.get("purpose")
        service = purpose in SERVICE_SECTORS
        a.setdefault("valid_from", timezone.now())
        if purpose in QUICK_PURPOSES:  # one delivery or cab, one entry
            a["max_entries"] = 1
        # A service person, or whoever leads a group, must be reachable.
        if (service or a.get("max_entries", 1) > 1) and not re.fullmatch(r"\d{10}", a.get("visitor_phone", "")):
            raise serializers.ValidationError({"visitor_phone": "Enter this person's 10-digit mobile number."})
        if purpose != RELATIVE and a.get("extension_minutes", 0) > MAX_EXTENSION_MINUTES:
            raise serializers.ValidationError({"extension_minutes": "Extension can be at most 24 hours."})
        if service:
            a["stay_minutes"] = a.get("stay_minutes") or SERVICE_DEFAULT_STAY_MINUTES
            if not 30 <= a["stay_minutes"] <= SERVICE_MAX_STAY_MINUTES:
                raise serializers.ValidationError({"stay_minutes": "Stay must be between 30 minutes and 24 hours."})
            a["valid_to"] = a["valid_from"] + SERVICE_ENTRY_WINDOW
        else:
            a["stay_minutes"] = None
            if purpose in QUICK_PURPOSES:  # no time period to fill in
                a["valid_to"] = a["valid_from"] + QUICK_ENTRY_WINDOW
                a["extension_minutes"] = 0
            elif "valid_to" not in a:
                raise serializers.ValidationError({"valid_to": "This field is required."})
            elif purpose == RELATIVE and a["valid_to"] - a["valid_from"] > RELATIVE_MAX_STAY:
                raise serializers.ValidationError({"valid_to": "A relative's stay can be at most 180 days."})
            elif purpose != RELATIVE and a["valid_to"] - a["valid_from"] > MAX_VALID_PERIOD:
                raise serializers.ValidationError({"valid_to": "A pass can be valid for at most 24 hours."})
        if a["valid_to"] <= a["valid_from"]:
            raise serializers.ValidationError("valid_to must be after valid_from")
        if a["valid_to"] <= timezone.now():
            raise serializers.ValidationError("Pass already expired")
        return a

    def to_representation(self, p):
        data = super().to_representation(p)
        # Expiry is derived from the clock, so report it here instead of storing it.
        if p.status == "active" and p.entry_ends < timezone.now():
            data["status"] = "expired"
        return data


class PassListCreate(APIView):
    permission_classes = [role_required("resident", "admin")]

    def get(self, request):
        purge_old_passes(request.user.society_id)
        qs = (
            VisitorPass.objects.filter(society_id=request.user.society_id)
            .select_related("flat__tower")
            .prefetch_related("logs__visitor_pass")
        )
        if request.user.role == "resident":
            qs = qs.filter(flat_id=request.user.flat_id)
        return Response(PassSerializer(qs[:300], many=True).data)

    def post(self, request):
        u = request.user
        if u.role != "resident" or not u.flat_id:
            return Response({"detail": "Only residents with a flat can create passes."}, status=403)
        s = PassSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        code = new_code()
        while VisitorPass.objects.filter(society_id=u.society_id, status="active", pass_code=code).exists():
            code = new_code()  # code unique among active passes in the society
        p = s.save(society_id=u.society_id, flat_id=u.flat_id, created_by=u, pass_code=code)
        return Response(PassSerializer(p).data, status=status.HTTP_201_CREATED)


class PassCancel(APIView):
    permission_classes = [role_required("resident")]

    def delete(self, request, pk):
        p = VisitorPass.objects.filter(pk=pk, flat_id=request.user.flat_id, status="active").first()
        if not p:
            return Response({"detail": "Not found."}, status=404)
        p.status = "cancelled"
        p.save(update_fields=["status"])
        return Response(status=204)
