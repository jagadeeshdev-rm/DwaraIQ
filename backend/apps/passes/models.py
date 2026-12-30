import secrets
from datetime import timedelta

from django.conf import settings
from django.db import models


# Purposes that count as a service visit. Keep in step with SECTORS in DashboardView.tsx.
SERVICE_SECTORS = [
    "Electrician", "Plumber", "Carpenter", "Painter", "AC repair", "Appliance repair",
    "Cleaning", "Pest control", "Internet / Cable", "Salon / Beauty", "Tutor", "Other service",
]
SERVICE_DEFAULT_STAY_MINUTES = 3 * 60
SERVICE_MAX_STAY_MINUTES = 24 * 60
# How long after the expected arrival the code can still be used to get in.
SERVICE_ENTRY_WINDOW = timedelta(hours=12)


# Relatives come and go freely; max_entries is how many of them may be inside at once.
RELATIVE = "Relative"
RELATIVE_MAX_STAY = timedelta(days=180)
# Delivery and cab need no time period from the resident.
QUICK_PURPOSES = ["Delivery", "Cab"]
QUICK_ENTRY_WINDOW = timedelta(hours=12)
MAX_EXTENSION_MINUTES = 24 * 60
RELATIVE_MAX_EXTENSION_MINUTES = 180 * 24 * 60
# Guests and "Other": longest validity a resident can type. Relatives are limited by RELATIVE_MAX_STAY instead.
MAX_VALID_PERIOD = timedelta(hours=24)
# Pass records are deleted this long after they end.
RECORD_RETENTION = timedelta(days=30)
MAX_ENTRIES = 100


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
    # Service visits only: allowed stay, counted from gate entry.
    stay_minutes = models.PositiveSmallIntegerField(null=True, blank=True)
    # Extra time the resident allows after the period ends, before the visitor counts as overstaying.
    extension_minutes = models.PositiveIntegerField(default=0)
    max_entries = models.PositiveSmallIntegerField(default=1)
    entries_used = models.PositiveSmallIntegerField(default=0)
    pass_code = models.CharField(max_length=6, default=new_code, db_index=True)
    status = models.CharField(max_length=10, choices=STATUS, default="active")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["flat", "valid_to"])]
        ordering = ["-created_at"]

    @property
    def extension(self):
        return timedelta(minutes=self.extension_minutes)

    @property
    def entry_ends(self):
        """Last moment the pass lets someone in. Relatives may still return during their extension."""
        return self.valid_to + self.extension if self.purpose == RELATIVE else self.valid_to
