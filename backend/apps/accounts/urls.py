from django.urls import path
from rest_framework_simplejwt.views import TokenRefreshView

from .views import (MeView, OtpSendView, OtpVerifyView, RegisterView, RegistrationDecision,
                    RegistrationList, SocietyOptions, PermissionOptions, SuperAdminDecision, SuperAdminList, EmailVerifyView, EmailResendView,
                    MfaSetup, MfaEnable, MfaVerify, SuperAdminRegister)

urlpatterns = [
    path("auth/otp/send", OtpSendView.as_view()),
    path("auth/otp/verify", OtpVerifyView.as_view()),
    path("auth/token/refresh", TokenRefreshView.as_view()),
    path("me", MeView.as_view()),
    path("auth/register", RegisterView.as_view()),
    path("auth/register/verify-email", EmailVerifyView.as_view()),
    path("auth/register/resend-email", EmailResendView.as_view()),
    path("auth/register/superadmin", SuperAdminRegister.as_view()),
    path("auth/mfa/setup", MfaSetup.as_view()),
    path("auth/mfa/enable", MfaEnable.as_view()),
    path("auth/mfa/verify", MfaVerify.as_view()),
    path("public/societies", SocietyOptions.as_view()),
    path("public/permissions", PermissionOptions.as_view()),
    path("superadmin/admins", SuperAdminList.as_view()),
    path("superadmin/admins/<int:pk>/decision", SuperAdminDecision.as_view()),
    path("admin/registrations", RegistrationList.as_view()),
    path("admin/registrations/<int:pk>/decision", RegistrationDecision.as_view()),
]
