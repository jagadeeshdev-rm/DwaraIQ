from rest_framework.permissions import BasePermission


def has_perm(user, perm):
    return user.role != "admin" or perm in (user.permissions or [])


def role_required(*roles, perm=None):
    """Role check. `perm` only restricts admins; residents and guards are unaffected."""

    class _Perm(BasePermission):
        def has_permission(self, request, view):
            u = request.user
            if not (u and u.is_authenticated and u.role in roles and u.society_id and u.status == "approved"):
                return False
            return perm is None or has_perm(u, perm)

    _Perm.__name__ = "Role_" + "_".join(roles) + (f"_{perm}" if perm else "")
    return _Perm


class IsSuperAdmin(BasePermission):
    """Platform owner. Not tied to any society."""

    def has_permission(self, request, view):
        u = request.user
        return bool(u and u.is_authenticated and u.role == "superadmin" and u.status == "approved" and u.is_active and u.totp_enabled)
