from django.db import models


class Society(models.Model):
    name = models.CharField(max_length=120)
    city = models.CharField(max_length=80, blank=True)
    photo_retention_days = models.PositiveIntegerField(default=30)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name_plural = "societies"

    def __str__(self):
        return self.name


class Tower(models.Model):
    society = models.ForeignKey(Society, on_delete=models.CASCADE, related_name="towers")
    name = models.CharField(max_length=40)

    class Meta:
        unique_together = ("society", "name")

    def __str__(self):
        return f"{self.name} ({self.society})"


class Flat(models.Model):
    tower = models.ForeignKey(Tower, on_delete=models.CASCADE, related_name="flats")
    number = models.CharField(max_length=20)
    floor = models.PositiveIntegerField(default=0)

    class Meta:
        unique_together = ("tower", "number")

    @property
    def society_id(self):
        return self.tower.society_id

    def label(self):
        return f"Flat {self.number} · {self.tower.name}"

    def __str__(self):
        return self.label()
