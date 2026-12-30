# DwaraIQ (local dev)

## Run
API (Django, SQLite, port 8000):
    cd backend
    .venv\Scripts\python manage.py migrate
    .venv\Scripts\python manage.py seed_demo
    .venv\Scripts\python manage.py runserver 8000

Web (Next.js, port 3000):
    cd frontend
    npm run dev

## Demo logins (OTP is printed in the API console and shown on the login page in dev mode)
- Resident: 9000000001 (Flat 402, Tower B)   - Resident 2: 9000000004
- Guard:    9000000002
- Admin:    9000000003
- Super Admin (platform owner): 9000000000  (dev seed; production must add a password/2FA step)

## Tests
    cd backend
    .venv\Scripts\python manage.py test

## Dev-only shortcuts (remove before production)
- OTP echoed in API response (DWARAIQ_DEV_OTP=1). Set DWARAIQ_DEV_OTP=0 and plug in an SMS provider.
- Tokens stored in localStorage. Move to httpOnly cookies.
- DEBUG=True and the default SECRET_KEY in settings.py.

## Registration flow
1. Resident or guard registers at /register/resident or /register/guard (status = pending, no login yet).
2. Admin sees the request in Admin portal > Registrations and clicks Approve or Reject.
3. Approved users log in with mobile + OTP. Pending or rejected users get a clear message.
Admins are never self-registered. Create them with `seed_demo` or `manage.py createsuperuser`.

## Admin registration and permissions
- Committee admins register at /register/admin: choose society, committee role, and the permissions they need.
- Admin sign-ups are approved by the platform Super Admin in the web app (Login > Super Admin login > Needs approval),
  choosing exactly which permissions to grant. Django Admin offers the same as a fallback. Society admins can NOT approve other admins.
- Create the super-admin once: `cd backend` then `.venv\Scripts\python manage.py createsuperuser` (phone + password).
- Permissions: registrations (approve/reject resident and guard sign-ups), members (full directory), logs (gate activity, muster, reports).
  The API enforces them; the dashboard only shows what is granted.

## Email and two-factor
- Admins register with an email and must verify it with a 6-digit code before the Super Admin can approve them.
  Dev: the code shows on the page and prints in the API terminal (console email backend). Production: set MAIL_BACKEND (SMTP/SES).
- Super Admin login = mobile OTP + authenticator-app code (TOTP). First login shows a QR code and 8 one-time recovery codes.
  Secret is encrypted at rest, codes cannot be replayed, 5 wrong codes lock the account for 15 minutes.
- Lost phone: use a recovery code, or the owner runs `cd backend` then `.venv\Scripts\python manage.py reset_mfa 9000000000`.
- Resident and guard stay on mobile OTP only.

## Super Admin sign-up
`/register/superadmin` (also in the Login dropdown). Needs a secret setup key from the server: env `DWARAIQ_SUPERADMIN_KEY`.
Dev default is `dwaraiq-dev-setup` (public, dev only). Empty key = sign-up disabled. 2FA is enrolled at first login.
