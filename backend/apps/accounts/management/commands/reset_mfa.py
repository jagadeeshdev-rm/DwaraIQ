from django.core.management.base import BaseCommand, CommandError

from apps.accounts.models import User


class Command(BaseCommand):
    help = "Reset Super Admin two-factor so the owner can enrol a new authenticator (lost phone, dev reset)."

    def add_arguments(self, parser):
        parser.add_argument("phone")

    def handle(self, *args, phone, **opts):
        u = User.objects.filter(phone=phone, role="superadmin").first()
        if not u:
            raise CommandError("No Super Admin with that phone.")
        u.totp_secret_enc, u.totp_enabled, u.totp_last_step = "", False, 0
        u.recovery_hashes, u.mfa_failures, u.mfa_locked_until = [], 0, None
        u.save()
        self.stdout.write(self.style.SUCCESS("Two-factor reset. The next login will show the QR code again."))
