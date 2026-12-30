import hmac
import secrets
from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from apps.societies.models import Flat, Society

from . import mfa
from .emails import check_verification_code, notify_decision, send_verification_code
from .models import OTP, User
from .perms import ADMIN_PERMS, DESIGNATIONS
from .permissions import IsSuperAdmin, has_perm, role_required

ROLE_CHOICES = ["resident", "guard", "admin", "superadmin"]  # superadmin: login only, never self-registered


def hash_code(phone: str, code: str) -> str:
    return salted_hmac("dwaraiq.otp", f"{phone}:{code}").hexdigest()


def user_payload(u: User) -> dict:
    return {
        "id": u.id,
        "name": u.name,
        "phone": u.phone,
        "role": u.role,
        "society": u.society.name if u.society_id else None,
        "flat": u.flat.label() if u.flat_id else None,
        "flat_id": u.flat_id,
        "status": u.status,
        "designation": u.designation,
        "email": u.email if u.role in ("admin", "superadmin") else "",
        "permissions": u.permissions if u.role == "admin" else [],
    }


def issue_tokens(user: User) -> dict:
    refresh = RefreshToken.for_user(user)
    return {"access": str(refresh.access_token), "refresh": str(refresh), "user": user_payload(user)}


class SendSerializer(serializers.Serializer):
    phone = serializers.RegexField(r"^[6-9]\d{9}$")
    role = serializers.ChoiceField(ROLE_CHOICES)


class VerifySerializer(SendSerializer):
    otp = serializers.RegexField(r"^\d{6}$")


class OtpSendView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_scope = "otp"

    def post(self, request):
        s = SendSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        phone, role = s.validated_data["phone"], s.validated_data["role"]

        user = User.objects.filter(phone=phone, role=role, is_active=True).first()
        if user and user.status == "pending" and user.role == "admin" and not user.email_verified:
            return Response({"detail": "Verify your email first. Register again with the same mobile number to get a new code.",
                             "code": "email_unverified"}, status=403)
        if user and user.status == "pending":
            who = "the DwaraIQ platform team" if role == "admin" else "your society admin"
            return Response({"detail": f"Your registration is waiting for approval by {who}.", "code": "pending"}, status=403)
        if user and user.status == "rejected":
            return Response({"detail": "Your registration was not approved. Contact support.", "code": "rejected"}, status=403)
        recent = OTP.objects.filter(phone=phone, created_at__gte=timezone.now() - timedelta(hours=1)).count()
        if recent >= settings.OTP_MAX_PER_HOUR:
            return Response({"detail": "Too many OTP requests. Try again later."}, status=429)

        if user is None:
            # Production: same response for unknown numbers (no account enumeration).
            if settings.DEV_OTP:
                return Response({"detail": f"This number is not registered as {role}."}, status=404)
            return Response({"detail": "OTP sent if the number is registered."})

        code = f"{secrets.randbelow(10**6):06d}"
        OTP.objects.create(
            phone=phone,
            code_hash=hash_code(phone, code),
            expires_at=timezone.now() + timedelta(seconds=settings.OTP_TTL_SECONDS),
        )
        body = {"detail": "OTP sent."}
        if settings.DEV_OTP:
            print(f"\n[DwaraIQ DEV] OTP for {phone}: {code}\n", flush=True)
            body["dev_otp"] = code
        return Response(body)


class OtpVerifyView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_scope = "otp"

    def post(self, request):
        s = VerifySerializer(data=request.data)
        s.is_valid(raise_exception=True)
        phone, role, code = s.validated_data["phone"], s.validated_data["role"], s.validated_data["otp"]
        bad = Response({"detail": "Invalid or expired OTP."}, status=status.HTTP_400_BAD_REQUEST)

        otp = OTP.objects.filter(phone=phone, used=False, expires_at__gt=timezone.now()).order_by("-created_at").first()
        user = User.objects.filter(phone=phone, role=role, is_active=True, status="approved").first()
        if not otp or not user or otp.attempts >= settings.OTP_MAX_ATTEMPTS:
            return bad
        otp.attempts += 1
        if not constant_time_compare(otp.code_hash, hash_code(phone, code)):
            otp.save(update_fields=["attempts"])
            return bad
        otp.used = True
        otp.save(update_fields=["attempts", "used"])

        if user.role == "superadmin":
            # Phone OTP is only step 1 for the platform owner. No login token until the authenticator code passes.
            return Response({"mfa_required": True, "mfa_token": mfa.make_mfa_token(user), "totp_enrolled": user.totp_enabled})
        return Response(issue_tokens(user))


class MeView(APIView):
    def get(self, request):
        return Response(user_payload(request.user))


class RegisterSerializer(serializers.Serializer):
    name = serializers.CharField(min_length=2, max_length=120)
    phone = serializers.RegexField(r"^[6-9]\d{9}$")
    role = serializers.ChoiceField(["resident", "guard", "admin"])
    society_id = serializers.IntegerField()
    flat_id = serializers.IntegerField(required=False, allow_null=True)
    designation = serializers.ChoiceField(DESIGNATIONS, required=False)
    email = serializers.EmailField(required=False)
    requested_permissions = serializers.ListField(
        child=serializers.ChoiceField(list(ADMIN_PERMS)), required=False, allow_empty=True
    )

    def validate(self, a):
        if a["role"] == "admin":
            if not a.get("designation"):
                raise serializers.ValidationError({"designation": "Select your committee role."})
            if not a.get("requested_permissions"):
                raise serializers.ValidationError({"requested_permissions": "Select at least one permission."})
            if not a.get("email"):
                raise serializers.ValidationError({"email": "Email is required for admins."})
            a["email"] = a["email"].strip().lower()
            a["requested_permissions"] = sorted(set(a["requested_permissions"]))
        else:
            a.pop("email", None)
            a.pop("designation", None)
            a.pop("requested_permissions", None)
        return a


class RegisterView(APIView):
    """Public sign-up. Creates a PENDING user. No tokens until approved.
    Residents/guards: approved by their society admin. Admins: approved by the platform super-admin."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_scope = "register"

    def post(self, request):
        s = RegisterSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        society = Society.objects.filter(pk=d["society_id"]).first()
        if not society:
            return Response({"detail": "Society not found."}, status=404)
        flat = None
        if d["role"] == "resident":
            flat = Flat.objects.filter(pk=d.get("flat_id"), tower__society_id=society.id).first()
            if not flat:
                return Response({"detail": "Select your flat."}, status=400)
        existing = User.objects.filter(phone=d["phone"]).first()
        if d["role"] == "admin":
            taken = User.objects.filter(email__iexact=d["email"]).exclude(pk=existing.pk if existing else None).exists()
            if taken:
                return Response({"detail": "This email is already in use."}, status=409)
        # Pending admin who never verified the email: let them retry (new email, new code).
        if existing and existing.role == "admin" and d["role"] == "admin" and existing.status == "pending" and not existing.email_verified:
            existing.email = d["email"]
            existing.name = d["name"].strip()
            existing.designation = d["designation"]
            existing.requested_permissions = d["requested_permissions"]
            existing.save(update_fields=["email", "name", "designation", "requested_permissions"])
            return self._email_step(existing)
        if existing:
            msg = {
                "pending": "This number is already registered and waiting for approval.",
                "approved": "This number is already registered. Please log in.",
                "rejected": "This registration was not approved. Contact support.",
            }[existing.status]
            return Response({"detail": msg}, status=409)
        user = User.objects.create_user(
            phone=d["phone"], name=d["name"].strip(), role=d["role"],
            society=society, flat=flat, status="pending",
            designation=d.get("designation", ""), requested_permissions=d.get("requested_permissions", []),
            email=d.get("email", ""),
        )
        if d["role"] == "admin":
            return self._email_step(user)
        who = "the DwaraIQ platform team" if d["role"] == "admin" else "your society admin"
        return Response({"detail": f"Registration submitted. You can log in once {who} approves."}, status=201)


    @staticmethod
    def _email_step(user):
        code = send_verification_code(user)
        body = {"detail": f"We sent a verification code to {user.email}.", "email_verification_required": True}
        if settings.DEV_OTP:
            print(f"\n[DwaraIQ DEV] Email code for {user.email}: {code}\n", flush=True)
            body["dev_email_code"] = code
        return Response(body, status=201)


class SuperAdminRegister(APIView):
    """Platform owner sign-up. Needs the server's secret setup key; 2FA is enrolled on first login."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_scope = "register"

    class In(serializers.Serializer):
        name = serializers.CharField(max_length=120)
        phone = serializers.RegexField(r"^[6-9]\d{9}$")
        email = serializers.EmailField()
        setup_key = serializers.CharField(max_length=128)

    def post(self, request):
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        key = settings.SUPERADMIN_SETUP_KEY
        if not key:
            return Response({"detail": "Super Admin sign-up is disabled on this server."}, status=403)
        if not hmac.compare_digest(d["setup_key"].encode(), key.encode()):
            return Response({"detail": "Invalid setup key."}, status=403)
        email = d["email"].strip().lower()
        if User.objects.filter(phone=d["phone"]).exists():
            return Response({"detail": "This mobile number is already registered."}, status=409)
        if User.objects.filter(email__iexact=email).exists():
            return Response({"detail": "This email is already in use."}, status=409)
        User.objects.create_user(phone=d["phone"], name=d["name"].strip(), role="superadmin",
                                 status="approved", email=email)
        return Response({"detail": "Super Admin created. Log in to set up two-factor."}, status=201)


class EmailVerifyView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_scope = "otp"

    class In(serializers.Serializer):
        phone = serializers.RegexField(r"^[6-9]\d{9}$")
        code = serializers.RegexField(r"^\d{6}$")

    def post(self, request):
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        u = User.objects.filter(phone=s.validated_data["phone"], role="admin", status="pending", email_verified=False).first()
        if not u or not check_verification_code(u, s.validated_data["code"]):
            return Response({"detail": "Invalid or expired code."}, status=400)
        u.email_verified = True
        u.save(update_fields=["email_verified"])
        return Response({"detail": "Email verified. The platform team will review your request."})


class EmailResendView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_scope = "otp"

    def post(self, request):
        phone = str(request.data.get("phone", ""))
        u = User.objects.filter(phone=phone, role="admin", status="pending", email_verified=False).exclude(email="").first()
        if u:
            code = send_verification_code(u)
            if settings.DEV_OTP:
                return Response({"detail": "Code sent.", "dev_email_code": code})
        return Response({"detail": "If a pending admin request exists, a new code was sent."})  # no enumeration


class SocietyOptions(APIView):
    """Public: society + flat names for the registration form. Names only."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        out = []
        for soc in Society.objects.prefetch_related("towers__flats"):
            flats = [
                {"id": f.id, "label": f.label()}
                for t in soc.towers.all().order_by("name")
                for f in sorted(t.flats.all(), key=lambda x: x.number)
            ]
            out.append({"id": soc.id, "name": soc.name, "flats": flats})
        return Response(out)


class PermissionOptions(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        return Response({
            "permissions": [{"code": k, "label": v} for k, v in ADMIN_PERMS.items()],
            "designations": DESIGNATIONS,
        })


class RegistrationList(APIView):
    permission_classes = [role_required("admin", perm="registrations")]

    def get(self, request):
        if request.query_params.get("status") != "pending" and not has_perm(request.user, "members"):
            return Response({"detail": "You do not have permission to view all members."}, status=403)
        qs = User.objects.filter(society_id=request.user.society_id, role__in=["resident", "guard"]).select_related("flat__tower")
        st = request.query_params.get("status")
        if st in ("pending", "approved", "rejected"):
            qs = qs.filter(status=st)
        qs = qs.order_by("-created_at")[:200]
        return Response([
            {"id": u.id, "name": u.name, "phone": u.phone, "role": u.role, "status": u.status,
             "flat": u.flat.label() if u.flat_id else None, "created_at": u.created_at}
            for u in qs
        ])


class RegistrationDecision(APIView):
    permission_classes = [role_required("admin", perm="registrations")]

    class In(serializers.Serializer):
        decision = serializers.ChoiceField(["approve", "reject"])

    def post(self, request, pk):
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        u = User.objects.filter(pk=pk, society_id=request.user.society_id, role__in=["resident", "guard"]).first()
        if not u:
            return Response({"detail": "Not found."}, status=404)
        u.status = "approved" if s.validated_data["decision"] == "approve" else "rejected"
        u.reviewed_by = request.user
        u.reviewed_at = timezone.now()
        u.save(update_fields=["status", "reviewed_by", "reviewed_at"])
        return Response({"id": u.id, "status": u.status})


def admin_row(u: User) -> dict:
    return {
        "id": u.id, "name": u.name, "phone": u.phone, "status": u.status, "designation": u.designation,
        "email": u.email, "email_verified": u.email_verified,
        "society": u.society.name if u.society_id else None,
        "requested_permissions": u.requested_permissions, "permissions": u.permissions,
        "created_at": u.created_at,
    }


class SuperAdminList(APIView):
    permission_classes = [IsSuperAdmin]

    def get(self, request):
        qs = User.objects.filter(role="admin").select_related("society").order_by("-created_at")
        st = request.query_params.get("status")
        if st in ("pending", "approved", "rejected"):
            qs = qs.filter(status=st)
        return Response({
            "permission_options": [{"code": k, "label": v} for k, v in ADMIN_PERMS.items()],
            "admins": [admin_row(u) for u in qs[:200]],
        })


class SuperAdminDecision(APIView):
    """Approve/reject an admin and set exactly which permissions they hold."""

    permission_classes = [IsSuperAdmin]

    class In(serializers.Serializer):
        decision = serializers.ChoiceField(["approve", "reject", "update"])
        permissions = serializers.ListField(child=serializers.ChoiceField(list(ADMIN_PERMS)), required=False)

    def post(self, request, pk):
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        u = User.objects.filter(pk=pk, role="admin").first()
        if not u:
            return Response({"detail": "Not found."}, status=404)
        perms = sorted(set(d.get("permissions", u.requested_permissions or [])))
        if d["decision"] == "approve":
            if not u.email_verified:
                return Response({"detail": "This admin has not verified their email yet."}, status=409)
            u.status, u.permissions = "approved", perms
        elif d["decision"] == "update":
            if u.status != "approved":
                return Response({"detail": "Approve the admin first."}, status=409)
            u.permissions = sorted(set(d.get("permissions", [])))
        else:
            u.status, u.permissions = "rejected", []
        u.reviewed_by = request.user
        u.reviewed_at = timezone.now()
        u.save(update_fields=["status", "permissions", "reviewed_by", "reviewed_at"])
        if d["decision"] in ("approve", "reject"):
            notify_decision(u, d["decision"] == "approve", u.permissions)
        return Response(admin_row(u))


class MfaBase(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_scope = "mfa"

    def user_from(self, request):
        return mfa.read_mfa_token(str(request.data.get("mfa_token", "")))


BAD_MFA = "Invalid or expired verification."


class MfaSetup(MfaBase):
    """Step 1 of first-time enrolment: returns a secret + otpauth URI for an authenticator app."""

    def post(self, request):
        u = self.user_from(request)
        if not u:
            return Response({"detail": BAD_MFA}, status=400)
        if u.totp_enabled:
            return Response({"detail": "Two-factor is already set up."}, status=409)
        secret = mfa.new_secret()
        u.totp_secret_enc = mfa.encrypt_secret(secret)
        u.save(update_fields=["totp_secret_enc"])
        return Response({"secret": secret, "otpauth_uri": mfa.otpauth_uri(u, secret)})


class MfaCode(serializers.Serializer):
    mfa_token = serializers.CharField()
    code = serializers.RegexField(r"^\d{6}$")


class MfaEnable(MfaBase):
    """Step 2: prove the app works, switch 2FA on, hand out one-time recovery codes (shown once)."""

    def post(self, request):
        s = MfaCode(data=request.data)
        s.is_valid(raise_exception=True)
        u = self.user_from(request)
        if not u or u.totp_enabled or not u.totp_secret_enc:
            return Response({"detail": BAD_MFA}, status=400)
        if mfa.is_locked(u):
            return Response({"detail": "Too many attempts. Try again later."}, status=429)
        if not mfa.check_totp(u, mfa.decrypt_secret(u.totp_secret_enc), s.validated_data["code"]):
            mfa.register_failure(u)
            return Response({"detail": "That code is not valid. Check the time on your phone."}, status=400)
        u.totp_enabled = True
        u.save(update_fields=["totp_enabled"])
        mfa.register_success(u)
        codes = mfa.make_recovery_codes(u)
        return Response({**issue_tokens(u), "recovery_codes": codes})


class MfaVerify(MfaBase):
    class In(serializers.Serializer):
        mfa_token = serializers.CharField()
        code = serializers.RegexField(r"^\d{6}$", required=False)
        recovery_code = serializers.CharField(required=False, max_length=32)

    def post(self, request):
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        u = self.user_from(request)
        if not u or not u.totp_enabled or not (d.get("code") or d.get("recovery_code")):
            return Response({"detail": BAD_MFA}, status=400)
        if mfa.is_locked(u):
            return Response({"detail": "Too many failed attempts. Try again in 15 minutes."}, status=429)
        if d.get("code"):
            ok = mfa.check_totp(u, mfa.decrypt_secret(u.totp_secret_enc), d["code"])
        else:
            ok = mfa.use_recovery_code(u, d["recovery_code"])
        if not ok:
            mfa.register_failure(u)
            return Response({"detail": "Invalid code."}, status=400)
        mfa.register_success(u)
        return Response({**issue_tokens(u), "recovery_codes_left": len(u.recovery_hashes or [])})
