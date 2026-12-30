from django.contrib import admin

from .models import Flat, Society, Tower

admin.site.register(Society)
admin.site.register(Tower)
admin.site.register(Flat)
