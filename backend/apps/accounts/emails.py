import secrets
from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac

from .models import EmailCode


def _hash(user_id: int, code: str) -> str:
    return salted_hmac("dwaraiq.emailcode", f"{user_id}:{code}").hexdigest()


def send_verification_code(user) -> str:
    code = f"{secrets.randbelow(10**6):06d}"
    EmailCode.objects.filter(user=user, used=False).update(used=True)  # only the newest code works
    EmailCode.objects.create(
        user=user, email=user.email, code_hash=_hash(user.pk, code),
        expires_at=timezone.now() + timedelta(seconds=settings.EMAIL_CODE_TTL_SECONDS),
    )
    send_mail(
        "Verify your DwaraIQ admin email",
        f"Hi {user.name},\n\nYour DwaraIQ verification code is {code}.\nIt expires in {settings.EMAIL_CODE_TTL_SECONDS // 60} minutes.\n\n"
        "If you did not request this, ignore this email.",
        settings.DWARAIQ_FROM_EMAIL, [user.email], fail_silently=False,
    )
    return code


def check_verification_code(user, code: str) -> bool:
    ec = EmailCode.objects.filter(user=user, used=False, email=user.email, expires_at__gt=timezone.now()).order_by("-created_at").first()
    if not ec or ec.attempts >= 5:
        return False
    ec.attempts += 1
    ok = constant_time_compare(ec.code_hash, _hash(user.pk, code))
    if ok:
        ec.used = True
    ec.save(update_fields=["attempts", "used"])
    return ok


def notify_decision(user, approved: bool, permissions=None):
    if not user.email:
        return
    if approved:
        body = f"Hi {user.name},\n\nYour DwaraIQ admin account is approved.\nPermissions: {', '.join(permissions or []) or 'none'}.\nLog in with your mobile number and OTP."
        subject = "Your DwaraIQ admin account is approved"
    else:
        body = f"Hi {user.name},\n\nYour DwaraIQ admin request was not approved. Contact support if this is a mistake."
        subject = "Your DwaraIQ admin request"
    send_mail(subject, body, settings.DWARAIQ_FROM_EMAIL, [user.email], fail_silently=True)
