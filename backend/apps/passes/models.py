import secrets

from django.conf import settings
from django.db import models


def new_code():
    return f"{secrets.randbelow(10**6):06d}"


class VisitorPass(models.Model):
    STATUS = [("active", "Active"), ("cancelled", "Cancelled"), ("used", "Used")]

    society = models.ForeignKey("societies.Society", on_delete=models.CASCADE, related_name="passes")
    flat = models.ForeignKey("societies.Flat", on_delete=models.CASCADE, related_name="passes")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    visitor_name = models.CharField(max_length=120)
    visitor_phone = models.CharField(max_length=15, blank=True)
    purpose = models.CharField(max_length=60, default="Guest")
    valid_from = models.DateTimeField()
    valid_to = models.DateTimeField()
    max_entries = models.PositiveSmallIntegerField(default=1)
    entries_used = models.PositiveSmallIntegerField(default=0)
    pass_code = models.CharField(max_length=6, default=new_code, db_index=True)
    status = models.CharField(max_length=10, choices=STATUS, default="active")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["flat", "valid_to"])]
        ordering = ["-created_at"]
