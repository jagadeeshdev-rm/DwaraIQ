from django.urls import path

from . import views

urlpatterns = [
    path("gate/logs", views.LogList.as_view()),
    path("gate/requests", views.WalkInCreate.as_view()),
    path("gate/requests/<int:pk>/decision", views.Decision.as_view()),
    path("gate/expected", views.Expected.as_view()),
    path("gate/verify", views.Verify.as_view()),
    path("gate/logs/<int:pk>/exit", views.Exit.as_view()),
    path("gate/logs/<int:pk>/extend", views.Extend.as_view()),
    path("muster", views.Muster.as_view()),
    path("flats", views.FlatList.as_view()),
    path("stats", views.Stats.as_view()),
]
