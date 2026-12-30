from django.contrib import admin, messages
from django.utils import timezone

from .models import OTP, User
from .perms import ADMIN_PERMS


@admin.register(User)
class UserAdmin(admin.ModelAdmin):
    list_display = ("name", "phone", "email", "email_verified", "role", "designation", "society", "status", "requested_permissions", "permissions")
    list_filter = ("status", "role", "society")
    search_fields = ("name", "phone")
    readonly_fields = ("created_at", "reviewed_by", "reviewed_at", "last_login")
    fields = ("name", "phone", "email", "email_verified", "role", "designation", "society", "flat", "status",
              "requested_permissions", "permissions", "is_active", "is_staff", "is_superuser",
              "reviewed_by", "reviewed_at", "created_at")
    actions = ["approve_grant_requested", "approve_no_permissions", "reject"]

    def _mark(self, request, qs, status):
        n = qs.update(status=status, reviewed_by=request.user if request.user.pk else None, reviewed_at=timezone.now())
        return n

    @admin.action(description="Approve and grant the permissions they requested")
    def approve_grant_requested(self, request, queryset):
        n = skipped = 0
        for u in queryset:
            if u.role == "admin" and not u.email_verified:
                skipped += 1  # never approve an admin whose email is unverified
                continue
            u.status = "approved"
            u.reviewed_at = timezone.now()
            if u.role == "admin":
                u.permissions = [p for p in (u.requested_permissions or []) if p in ADMIN_PERMS]
            u.save(update_fields=["status", "reviewed_at", "permissions"])
            n += 1
        self.message_user(request, f"{n} approved.", messages.SUCCESS)
        if skipped:
            self.message_user(request, f"{skipped} skipped: email not verified.", messages.WARNING)

    @admin.action(description="Approve with NO permissions (edit the user to grant some)")
    def approve_no_permissions(self, request, queryset):
        n = self._mark(request, queryset, "approved")
        queryset.filter(role="admin").update(permissions=[])
        self.message_user(request, f"{n} approved without permissions.", messages.WARNING)

    @admin.action(description="Reject")
    def reject(self, request, queryset):
        n = self._mark(request, queryset, "rejected")
        self.message_user(request, f"{n} rejected.", messages.WARNING)

    def save_model(self, request, obj, form, change):
        # Only grant known permission codes, even when edited by hand.
        obj.permissions = [p for p in (obj.permissions or []) if p in ADMIN_PERMS]
        super().save_model(request, obj, form, change)


admin.site.register(OTP)
