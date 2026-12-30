from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import role_required

from .models import VisitorPass, new_code


class PassSerializer(serializers.ModelSerializer):
    flat_label = serializers.CharField(source="flat.label", read_only=True)

    class Meta:
        model = VisitorPass
        fields = [
            "id", "visitor_name", "visitor_phone", "purpose", "valid_from", "valid_to",
            "max_entries", "entries_used", "pass_code", "status", "flat_label", "created_at",
        ]
        read_only_fields = ["entries_used", "pass_code", "status", "created_at"]

    def validate(self, a):
        if a["valid_to"] <= a["valid_from"]:
            raise serializers.ValidationError("valid_to must be after valid_from")
        if a["valid_to"] <= timezone.now():
            raise serializers.ValidationError("Pass already expired")
        return a


class PassListCreate(APIView):
    permission_classes = [role_required("resident", "admin")]

    def get(self, request):
        qs = VisitorPass.objects.filter(society_id=request.user.society_id).select_related("flat__tower")
        if request.user.role == "resident":
            qs = qs.filter(flat_id=request.user.flat_id)
        return Response(PassSerializer(qs[:100], many=True).data)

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
