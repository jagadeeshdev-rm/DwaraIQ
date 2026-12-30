from django.conf import settings
from django.db import models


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
