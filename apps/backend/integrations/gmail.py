import hashlib
import logging
import secrets
from datetime import timedelta
from urllib.parse import urlencode

import requests
from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import Role
from accounts.permissions import CanAccessQuotes, user_role_for_company
from companies.models import Company
from core.company_context import get_active_company_id

from .models import GmailConnection, GmailOAuthAttempt

logger = logging.getLogger(__name__)
GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GMAIL_API_URL = "https://gmail.googleapis.com/gmail/v1"
GMAIL_READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly"
GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send"
GMAIL_SCOPES = (GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE)
OAUTH_TIMEOUT = 20
MAX_SEARCH_THREADS = 10
MAX_THREAD_MESSAGES = 50


def _cipher():
    try:
        key = settings.GOOGLE_GMAIL_TOKEN_ENCRYPTION_KEY.encode("ascii")
        return Fernet(key)
    except (ValueError, UnicodeEncodeError):
        raise ValueError("Configura una clave Fernet para cifrar la conexión Gmail.")


def _company_and_user(request):
    company_id = get_active_company_id(request)
    role = user_role_for_company(request.user, company_id)
    if (
        role not in {Role.SUPERADMIN, Role.ADMIN_COMPANY, Role.OPERATOR}
        or not Company.objects.filter(pk=company_id, is_active=True).exists()
    ):
        raise PermissionDenied("No tienes permiso para conectar Gmail.")
    return company_id


def _oauth_configured():
    return all((
        settings.GOOGLE_GMAIL_CLIENT_ID,
        settings.GOOGLE_GMAIL_CLIENT_SECRET,
        settings.GOOGLE_GMAIL_REDIRECT_URI,
        settings.GOOGLE_GMAIL_TOKEN_ENCRYPTION_KEY,
    ))


class GmailConnectionView(APIView):
    permission_classes = [IsAuthenticated, CanAccessQuotes]

    def get(self, request):
        company_id = _company_and_user(request)
        connection = GmailConnection.objects.filter(
            company_id=company_id, user=request.user
        ).first()
        return Response({
            "connected": bool(connection),
            "email_address": connection.email_address if connection else "",
            "can_send": bool(connection) and GMAIL_SEND_SCOPE in connection.scopes.split(),
        })


class GmailOAuthStartView(APIView):
    permission_classes = [IsAuthenticated, CanAccessQuotes]

    def post(self, request):
        company_id = _company_and_user(request)
        if not _oauth_configured():
            return Response(
                {"detail": "Falta configurar OAuth de Gmail o la clave de cifrado."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        state = secrets.token_urlsafe(32)
        GmailOAuthAttempt.objects.filter(expires_at__lte=timezone.now()).delete()
        GmailOAuthAttempt.objects.create(
            company_id=company_id,
            user=request.user,
            state_hash=hashlib.sha256(state.encode("ascii")).hexdigest(),
            expires_at=timezone.now() + timedelta(minutes=10),
        )
        params = {
            "client_id": settings.GOOGLE_GMAIL_CLIENT_ID,
            "redirect_uri": settings.GOOGLE_GMAIL_REDIRECT_URI,
            "response_type": "code",
            "scope": " ".join(GMAIL_SCOPES),
            "access_type": "offline",
            "prompt": "consent",
            "state": state,
        }
        return Response({"authorization_url": f"{GOOGLE_AUTHORIZE_URL}?{urlencode(params)}"})


class GmailOAuthCallbackView(APIView):
    permission_classes = [IsAuthenticated, CanAccessQuotes]

    def post(self, request):
        company_id = _company_and_user(request)
        if not _oauth_configured():
            return Response(
                {"detail": "Falta configurar OAuth de Gmail o la clave de cifrado."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        code = request.data.get("code")
        state = request.data.get("state")
        if not isinstance(code, str) or not code or len(code) > 4096:
            return Response({"detail": "Google no devolvió un código válido."}, status=400)
        if not isinstance(state, str) or not state or len(state) > 256:
            return Response({"detail": "Estado OAuth inválido o expirado."}, status=400)

        state_hash = hashlib.sha256(state.encode("ascii", errors="ignore")).hexdigest()
        with transaction.atomic():
            attempt = GmailOAuthAttempt.objects.select_for_update().filter(
                state_hash=state_hash,
                company_id=company_id,
                user=request.user,
                used_at__isnull=True,
                expires_at__gt=timezone.now(),
            ).first()
            if not attempt:
                return Response({"detail": "Estado OAuth inválido o expirado."}, status=400)
            attempt.used_at = timezone.now()
            attempt.save(update_fields=["used_at"])

        try:
            token_response = requests.post(
                GOOGLE_TOKEN_URL,
                data={
                    "code": code,
                    "client_id": settings.GOOGLE_GMAIL_CLIENT_ID,
                    "client_secret": settings.GOOGLE_GMAIL_CLIENT_SECRET,
                    "redirect_uri": settings.GOOGLE_GMAIL_REDIRECT_URI,
                    "grant_type": "authorization_code",
                },
                timeout=OAUTH_TIMEOUT,
            )
            token_response.raise_for_status()
            tokens = token_response.json()
            refresh_token = tokens.get("refresh_token")
            access_token = tokens.get("access_token")
            if not isinstance(refresh_token, str) or not refresh_token:
                return Response(
                    {
                        "detail": (
                            "Google no devolvió refresh token; "
                            "vuelve a autorizar con consentimiento."
                        )
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if not isinstance(access_token, str) or not access_token:
                return Response({"detail": "Google no devolvió un token válido."}, status=502)
            profile_response = requests.get(
                f"{GMAIL_API_URL}/users/me/profile",
                headers={"Authorization": f"Bearer {access_token}"},
                timeout=OAUTH_TIMEOUT,
            )
            profile_response.raise_for_status()
            email_address = profile_response.json().get("emailAddress")
            if not isinstance(email_address, str) or "@" not in email_address:
                return Response(
                    {"detail": "No se pudo confirmar la cuenta Gmail autorizada."}, status=502
                )
            encrypted = _cipher().encrypt(refresh_token.encode("utf-8"))
            granted = tokens.get("scope")
            granted_scopes = granted if isinstance(granted, str) else ""
        except requests.Timeout:
            logger.warning("Gmail OAuth timed out for user %s.", request.user.pk)
            return Response(
                {"detail": "Google tardó demasiado en responder. Vuelve a conectar Gmail."},
                status=502,
            )
        except requests.RequestException:
            logger.warning("Gmail OAuth exchange failed for user %s.", request.user.pk)
            return Response(
                {"detail": "Google no confirmó la conexión. Intenta autorizar Gmail de nuevo."},
                status=502,
            )
        except (ValueError, InvalidToken):
            return Response(
                {"detail": "No se pudo cifrar la conexión. Revisa la clave de cifrado Gmail."},
                status=503,
            )

        GmailConnection.objects.update_or_create(
            company_id=company_id,
            user=request.user,
            defaults={
                "email_address": email_address,
                "encrypted_refresh_token": encrypted,
                "scopes": granted_scopes[:500],
            },
        )
        return Response({"connected": True, "email_address": email_address})


def _refresh_access_token(connection):
    try:
        refresh_token = _cipher().decrypt(bytes(connection.encrypted_refresh_token)).decode("utf-8")
    except (InvalidToken, UnicodeDecodeError, ValueError):
        logger.error(
            "Stored Gmail refresh token cannot be decrypted for connection %s.", connection.pk
        )
        raise ValueError("No se pudo leer la conexión Gmail; vuelve a conectarla.")
    response = requests.post(
        GOOGLE_TOKEN_URL,
        data={
            "client_id": settings.GOOGLE_GMAIL_CLIENT_ID,
            "client_secret": settings.GOOGLE_GMAIL_CLIENT_SECRET,
            "refresh_token": refresh_token,
            "grant_type": "refresh_token",
        },
        timeout=OAUTH_TIMEOUT,
    )
    response.raise_for_status()
    access_token = response.json().get("access_token")
    if not isinstance(access_token, str) or not access_token:
        raise ValueError("Google no devolvió un token válido; vuelve a conectar Gmail.")
    return access_token


def _header_map(headers):
    return {
        item.get("name", "").lower(): item.get("value", "")
        for item in headers
        if isinstance(item, dict)
    }


class GmailSearchView(APIView):
    permission_classes = [IsAuthenticated, CanAccessQuotes]

    def get(self, request):
        company_id = _company_and_user(request)
        cb_number = (request.query_params.get("cb_number") or "").strip().upper()
        if len(cb_number) != 10 or cb_number[0] != "S" or not cb_number[1:].isdigit():
            return Response({"detail": "CB inválido (formato S#########)."}, status=400)
        connection = GmailConnection.objects.filter(
            company_id=company_id, user=request.user
        ).first()
        if not connection:
            return Response(
                {"detail": "Conecta tu cuenta Gmail individual antes de buscar."},
                status=status.HTTP_409_CONFLICT,
            )
        if not _oauth_configured():
            return Response({"detail": "OAuth de Gmail no está configurado."}, status=503)
        try:
            access_token = _refresh_access_token(connection)
            headers = {"Authorization": f"Bearer {access_token}"}
            response = requests.get(
                f"{GMAIL_API_URL}/users/me/messages",
                params={"q": f"subject:{cb_number}", "maxResults": MAX_SEARCH_THREADS},
                headers=headers,
                timeout=OAUTH_TIMEOUT,
            )
            response.raise_for_status()
            messages = response.json().get("messages", [])
            thread_ids = list(dict.fromkeys(
                message.get("threadId") for message in messages
                if isinstance(message, dict) and isinstance(message.get("threadId"), str)
            ))
            threads = []
            for thread_id in thread_ids:
                thread_response = requests.get(
                    f"{GMAIL_API_URL}/users/me/threads/{thread_id}",
                    params={
                        "format": "metadata",
                        "metadataHeaders": ["From", "To", "Cc", "Subject", "Date", "Message-ID"],
                    },
                    headers=headers,
                    timeout=OAUTH_TIMEOUT,
                )
                thread_response.raise_for_status()
                thread = thread_response.json()
                thread_messages = []
                for message in thread.get("messages", [])[:MAX_THREAD_MESSAGES]:
                    payload = message.get("payload", {})
                    metadata = _header_map(payload.get("headers", []))
                    if cb_number.casefold() not in metadata.get("subject", "").casefold():
                        continue
                    thread_messages.append({
                        "id": message.get("id", ""),
                        "thread_id": thread_id,
                        "subject": metadata.get("subject", ""),
                        "from": metadata.get("from", ""),
                        "to": metadata.get("to", ""),
                        "cc": metadata.get("cc", ""),
                        "date": metadata.get("date", ""),
                        "message_id": metadata.get("message-id", ""),
                        "snippet": str(message.get("snippet", ""))[:240],
                    })
                if thread_messages:
                    threads.append({
                        "id": thread_id,
                        "messages": thread_messages,
                    })
        except requests.HTTPError as error:
            code = error.response.status_code if error.response is not None else None
            from_token_endpoint = str(getattr(error.response, "url", "")).startswith(
                GOOGLE_TOKEN_URL
            )
            if code == 401 or (code == 400 and from_token_endpoint):
                return Response(
                    {
                        "detail": (
                            "La autorización de Gmail expiró o fue revocada; "
                            "vuelve a conectar la cuenta."
                        )
                    },
                    status=409,
                )
            if code == 403:
                return Response(
                    {
                        "detail": (
                            "Google rechazó la lectura. Confirma que Gmail API esté habilitada "
                            "y que esta cuenta autorizó el acceso."
                        )
                    },
                    status=403,
                )
            google_status = ""
            try:
                google_status = str(error.response.json().get("error", {}).get("status", ""))[:40]
            except (AttributeError, ValueError):
                pass
            logger.warning(
                "Gmail API rejected search for connection %s (HTTP %s %s).",
                connection.pk, code, google_status,
            )
            return Response({"detail": "Gmail no pudo completar la búsqueda."}, status=502)
        except requests.Timeout:
            logger.warning("Gmail search timed out for connection %s.", connection.pk)
            return Response(
                {"detail": "La búsqueda en Gmail excedió el tiempo de espera."}, status=504
            )
        except requests.RequestException:
            logger.warning("Gmail search failed for connection %s.", connection.pk)
            return Response(
                {"detail": "No se pudo consultar Gmail. Inténtalo de nuevo."}, status=502
            )
        except ValueError as error:
            return Response({"detail": str(error)}, status=503)
        return Response({
            "cb_number": cb_number,
            "email_address": connection.email_address,
            "threads": threads,
        })
