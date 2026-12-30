"""TOTP 2FA helpers for the Super Admin. Secrets are encrypted at rest; codes cannot be replayed."""
import base64
import hashlib
import secrets
import time
from datetime import timedelta

import pyotp
from cryptography.fernet import Fernet
from django.conf import settings
from django.core import signing
from django.utils import timezone
from django.utils.crypto import constant_time_compare

SALT = "dwaraiq.mfa"
ISSUER = "DwaraIQ"


def _fernet() -> Fernet:
    key = base64.urlsafe_b64encode(hashlib.sha256(("dwaraiq.totp:" + settings.SECRET_KEY).encode()).digest())
    return Fernet(key)


def encrypt_secret(secret: str) -> str:
    return _fernet().encrypt(secret.encode()).decode()


def decrypt_secret(token: str) -> str:
    return _fernet().decrypt(token.encode()).decode()


def make_mfa_token(user) -> str:
    """Short-lived proof that the phone OTP step passed. NOT a login token."""
    return signing.dumps({"uid": user.pk, "stage": "mfa"}, salt=SALT)


def read_mfa_token(token: str):
    from .models import User

    try:
        data = signing.loads(token, salt=SALT, max_age=settings.MFA_TOKEN_TTL_SECONDS)
    except signing.BadSignature:
        return None
    if data.get("stage") != "mfa":
        return None
    return User.objects.filter(pk=data.get("uid"), role="superadmin", is_active=True, status="approved").first()


def new_secret() -> str:
    return pyotp.random_base32()


def otpauth_uri(user, secret: str) -> str:
    return pyotp.TOTP(secret).provisioning_uri(name=user.phone, issuer_name=ISSUER)


def is_locked(user) -> bool:
    return bool(user.mfa_locked_until and user.mfa_locked_until > timezone.now())


def register_failure(user):
    user.mfa_failures += 1
    if user.mfa_failures >= settings.MFA_MAX_FAILURES:
        user.mfa_locked_until = timezone.now() + timedelta(minutes=settings.MFA_LOCK_MINUTES)
        user.mfa_failures = 0
    user.save(update_fields=["mfa_failures", "mfa_locked_until"])


def register_success(user):
    user.mfa_failures = 0
    user.mfa_locked_until = None
    user.save(update_fields=["mfa_failures", "mfa_locked_until"])


def check_totp(user, secret: str, code: str, *, consume=True) -> bool:
    """Accept the current step +/- 1 (clock drift). A step can be used once."""
    totp = pyotp.TOTP(secret)
    now_step = int(time.time()) // 30
    for step in (now_step - 1, now_step, now_step + 1):
        if step <= user.totp_last_step:
            continue
        if constant_time_compare(totp.at(step * 30), code):
            if consume:
                user.totp_last_step = step
                user.save(update_fields=["totp_last_step"])
            return True
    return False


def _hash_recovery(code: str) -> str:
    return hashlib.sha256(("dwaraiq.recovery:" + code.replace("-", "").lower()).encode()).hexdigest()


def make_recovery_codes(user, n=8) -> list:
    codes = [f"{secrets.token_hex(2)}-{secrets.token_hex(2)}-{secrets.token_hex(2)}" for _ in range(n)]
    user.recovery_hashes = [_hash_recovery(c) for c in codes]
    user.save(update_fields=["recovery_hashes"])
    return codes


def use_recovery_code(user, code: str) -> bool:
    h = _hash_recovery(code.strip())
    if h in (user.recovery_hashes or []):
        user.recovery_hashes = [x for x in user.recovery_hashes if x != h]
        user.save(update_fields=["recovery_hashes"])
        return True
    return False
