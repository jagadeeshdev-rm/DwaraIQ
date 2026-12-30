from datetime import timedelta

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

# How long a walk-in (no pass) may stay before being flagged.
WALKIN_STAY = timedelta(hours=4)


def overdue_q(now):
    """Query form of GateLog.overdue; keep the two in step."""
    cutoff = now - WALKIN_STAY
    return Q(status__in=["approved", "leave_at_gate"], exit_at__isnull=True) & (
        Q(exit_due__lt=now)
        | Q(exit_due__isnull=True, visitor_pass__valid_to__lt=now)
        | Q(exit_due__isnull=True, visitor_pass__isnull=True, decided_at__lt=cutoff)
        | Q(exit_due__isnull=True, visitor_pass__isnull=True, decided_at__isnull=True, created_at__lt=cutoff)
    )


class GateLog(models.Model):
    STATUS = [
        ("waiting", "Waiting"),
        ("approved", "Approved"),
        ("denied", "Denied"),
        ("leave_at_gate", "Leave at gate"),
    ]

    society = models.ForeignKey("societies.Society", on_delete=models.CASCADE, related_name="gate_logs")
    flat = models.ForeignKey("societies.Flat", on_delete=models.CASCADE, related_name="gate_logs")
    visitor_pass = models.ForeignKey(
        "passes.VisitorPass", null=True, blank=True, on_delete=models.SET_NULL, related_name="logs"
    )
    guard = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+"
    )
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    visitor_name = models.CharField(max_length=120)
    purpose = models.CharField(max_length=60, default="Guest")
    status = models.CharField(max_length=15, choices=STATUS, default="waiting")
    created_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True, blank=True)
    exit_at = models.DateTimeField(null=True, blank=True)
    # Set at entry when the pass allows a fixed stay (service visits).
    exit_due = models.DateTimeField(null=True, blank=True)
    # Extension already granted for this visit, so the 24 hour cap can be enforced.
    extended_minutes = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["society", "created_at"]),
            models.Index(fields=["status", "created_at"]),
            models.Index(fields=["exit_at"]),
        ]

    @property
    def inside(self):
        return self.status in ("approved", "leave_at_gate") and self.exit_at is None

    @property
    def expected_exit(self):
        """Service visits: entry plus allowed stay. Other passes: end of validity. Walk-ins: entry plus WALKIN_STAY."""
        if self.exit_due:
            return self.exit_due
        if self.visitor_pass_id:
            return self.visitor_pass.valid_to
        return (self.decided_at or self.created_at) + WALKIN_STAY

    @property
    def overdue(self):
        return self.inside and self.expected_exit < timezone.now()
