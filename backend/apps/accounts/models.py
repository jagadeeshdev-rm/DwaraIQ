from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin
from django.db import models


class UserManager(BaseUserManager):
    def create_user(self, phone, password=None, **extra):
        if not phone:
            raise ValueError("phone required")
        user = self.model(phone=phone, **extra)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()  # residents/guards use OTP only
        user.save(using=self._db)
        return user

    def create_superuser(self, phone, password=None, **extra):
        extra.setdefault("is_staff", True)
        extra.setdefault("is_superuser", True)
        extra.setdefault("role", "superadmin")
        return self.create_user(phone, password, **extra)


class User(AbstractBaseUser, PermissionsMixin):
    ROLES = [("resident", "Resident"), ("guard", "Guard"), ("admin", "Admin"), ("superadmin", "Super Admin")]

    phone = models.CharField(max_length=10, unique=True)
    name = models.CharField(max_length=120)
    role = models.CharField(max_length=12, choices=ROLES, default="resident")
    society = models.ForeignKey(
        "societies.Society", null=True, blank=True, on_delete=models.SET_NULL, related_name="users"
    )
    flat = models.ForeignKey(
        "societies.Flat", null=True, blank=True, on_delete=models.SET_NULL, related_name="residents"
    )
    STATUSES = [("pending", "Pending"), ("approved", "Approved"), ("rejected", "Rejected")]
    status = models.CharField(max_length=10, choices=STATUSES, default="approved", db_index=True)
    reviewed_by = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    designation = models.CharField(max_length=40, blank=True)
    email = models.EmailField(blank=True)
    email_verified = models.BooleanField(default=False)
    # Super Admin 2FA (TOTP). Secret is encrypted at rest (see mfa.py).
    totp_secret_enc = models.CharField(max_length=200, blank=True)
    totp_enabled = models.BooleanField(default=False)
    totp_last_step = models.BigIntegerField(default=0)  # blocks reuse of a code
    recovery_hashes = models.JSONField(default=list, blank=True)
    mfa_failures = models.PositiveSmallIntegerField(default=0)
    mfa_locked_until = models.DateTimeField(null=True, blank=True)
    # Admin only: what they asked for at sign-up vs what the super-admin granted.
    requested_permissions = models.JSONField(default=list, blank=True)
    permissions = models.JSONField(default=list, blank=True)
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    USERNAME_FIELD = "phone"
    REQUIRED_FIELDS = ["name"]
    objects = UserManager()

    def __str__(self):
        return f"{self.name} ({self.role}) {self.phone}"


class OTP(models.Model):
    phone = models.CharField(max_length=10, db_index=True)
    code_hash = models.CharField(max_length=128)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    used = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)


class EmailCode(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="email_codes")
    email = models.EmailField()
    code_hash = models.CharField(max_length=128)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    used = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
