from django.urls import path

from .views import PassCancel, PassListCreate

urlpatterns = [
    path("passes", PassListCreate.as_view()),
    path("passes/<int:pk>", PassCancel.as_view()),
]
