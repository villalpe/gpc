from datetime import timedelta
from pathlib import Path

import dj_database_url
from decouple import config

BASE_DIR = Path(__file__).resolve().parent.parent

DEBUG = config("DJANGO_DEBUG", default=True, cast=bool)

if DEBUG:
    SECRET_KEY = config("DJANGO_SECRET_KEY", default="dev-secret-key-change-me")
else:
    SECRET_KEY = config("DJANGO_SECRET_KEY")  # obligatorio en prod

ALLOWED_HOSTS = config("DJANGO_ALLOWED_HOSTS", default="127.0.0.1,localhost").split(",")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "corsheaders",
    "rest_framework",
    "core",
    "companies",
    "accounts",
    "dashboard",
    "audit",
    "quotes",
    "integrations",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "config.middleware.RequestIDMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

# PostgreSQL / Render DATABASE_URL
DATABASE_URL = config("DATABASE_URL", default="")

if DATABASE_URL:
    DATABASES = {
        "default": dj_database_url.parse(
            DATABASE_URL,
            conn_max_age=600,
            ssl_require=False,  # Internal DB URL en Render
        )
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": config("POSTGRES_DB", default="gpc_db"),
            "USER": config("POSTGRES_USER", default="postgres"),
            "PASSWORD": config("POSTGRES_PASSWORD", default="postgres"),
            "HOST": config("POSTGRES_HOST", default="127.0.0.1"),
            "PORT": config("POSTGRES_PORT", default="5432"),
        }
    }

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "es-mx"
TIME_ZONE = "America/Mexico_City"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
AUTH_USER_MODEL = "accounts.User"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": (
        "rest_framework.permissions.IsAuthenticated",
    ),
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=30),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=7),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "AUTH_HEADER_TYPES": ("Bearer",),
}

CORS_ALLOWED_ORIGINS = config(
    "CORS_ALLOWED_ORIGINS",
    default="http://localhost:3000,http://127.0.0.1:3000",
).split(",")

CSRF_TRUSTED_ORIGINS = config(
    "CSRF_TRUSTED_ORIGINS",
    default="http://localhost:3000,http://127.0.0.1:3000",
).split(",")

FEDEX_BASE_URL = config(
    "FEDEX_BASE_URL",
    default="https://apis-sandbox.fedex.com",
)
FEDEX_API_KEY = config("FEDEX_API_KEY", default="")
FEDEX_SECRET_KEY = config("FEDEX_SECRET_KEY", default="")
FEDEX_ACCOUNT_NUMBER = config("FEDEX_ACCOUNT_NUMBER", default="")
FEDEX_ACCOUNT_ENCRYPTION_KEY = config("FEDEX_ACCOUNT_ENCRYPTION_KEY", default="")
DHL_EXPRESS_TEST_API_KEY = config("DHL_EXPRESS_TEST_API_KEY", default="")
DHL_EXPRESS_TEST_SECRET_KEY = config("DHL_EXPRESS_TEST_SECRET_KEY", default="")
DHL_EXPRESS_TEST_ACCOUNT_NUMBER = config("DHL_EXPRESS_TEST_ACCOUNT_NUMBER", default="")
DHL_EXPRESS_TIMEOUT_SECONDS = config("DHL_EXPRESS_TIMEOUT_SECONDS", default=20, cast=int)
GOOGLE_GMAIL_CLIENT_ID = config("GOOGLE_GMAIL_CLIENT_ID", default="")
GOOGLE_GMAIL_CLIENT_SECRET = config("GOOGLE_GMAIL_CLIENT_SECRET", default="")
GOOGLE_GMAIL_REDIRECT_URI = config(
    "GOOGLE_GMAIL_REDIRECT_URI",
    default="http://localhost:3000/api/gmail/oauth/callback",
)
GOOGLE_GMAIL_TOKEN_ENCRYPTION_KEY = config(
    "GOOGLE_GMAIL_TOKEN_ENCRYPTION_KEY", default=""
)
FEDEX_TIMEOUT_SECONDS = config("FEDEX_TIMEOUT_SECONDS", default=20, cast=int)
FEDEX_SHIPMENT_CREATION_ENABLED = config(
    "FEDEX_SHIPMENT_CREATION_ENABLED", default=False, cast=bool
)
FEDEX_CREATION_NOTIFICATION_TEST_EMAIL = config(
    "FEDEX_CREATION_NOTIFICATION_TEST_EMAIL", default=""
)

EMAIL_BACKEND = config(
    "EMAIL_BACKEND",
    default="django.core.mail.backends.smtp.EmailBackend",
)
EMAIL_HOST = config("EMAIL_HOST", default="smtp.gmail.com")
EMAIL_PORT = config("EMAIL_PORT", default=587, cast=int)
EMAIL_HOST_USER = config("EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = config("EMAIL_HOST_PASSWORD", default="")
EMAIL_USE_TLS = config("EMAIL_USE_TLS", default=True, cast=bool)
EMAIL_TIMEOUT = config("EMAIL_TIMEOUT", default=15, cast=int)
DEFAULT_FROM_EMAIL = config("DEFAULT_FROM_EMAIL", default=EMAIL_HOST_USER)
DATA_UPLOAD_MAX_MEMORY_SIZE = 32 * 1024 * 1024

SKYDROPX_BASE_URL = config("SKYDROPX_BASE_URL", default="")
SKYDROPX_API_KEY = config("SKYDROPX_API_KEY", default="")
SKYDROPX_SECRET_KEY = config("SKYDROPX_SECRET_KEY", default="")
SKYDROPX_TIMEOUT_SECONDS = config("SKYDROPX_TIMEOUT_SECONDS", default=20, cast=int)
SKYDROPX_QUOTE_POLL_TIMEOUT_SECONDS = config(
    "SKYDROPX_QUOTE_POLL_TIMEOUT_SECONDS", default=30, cast=float
)
SKYDROPX_QUOTE_POLL_INTERVAL_SECONDS = config(
    "SKYDROPX_QUOTE_POLL_INTERVAL_SECONDS", default=1.5, cast=float
)
