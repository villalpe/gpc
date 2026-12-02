import base64
import logging
import re
from email.message import EmailMessage
from email.utils import formataddr, getaddresses

import requests
from django.db import IntegrityError, transaction
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import CanAccessQuotes

from .gmail import (
    GMAIL_API_URL,
    GMAIL_SEND_SCOPE,
    OAUTH_TIMEOUT,
    _company_and_user,
    _header_map,
    _oauth_configured,
    _refresh_access_token,
)
from .models import FedexShipment, GmailConnection, GmailReply

logger = logging.getLogger(__name__)
MESSAGE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
CB_RE = re.compile(r"^S\d{9}$")
EMAIL_RE = re.compile(r"^[^@\s<>,;\"]+@[^@\s<>,;\"]+\.[^@\s<>,;\"]+$")
MAX_LABEL_BYTES = 10 * 1024 * 1024
MAX_TOTAL_BYTES = 20 * 1024 * 1024
MAX_RECIPIENTS = 20
METADATA_HEADERS = [
    "From", "To", "Cc", "Reply-To", "Subject", "Message-ID", "References", "In-Reply-To",
]


class ReplyError(Exception):
    def __init__(self, detail, code=status.HTTP_400_BAD_REQUEST):
        super().__init__(detail)
        self.detail = detail
        self.code = code


def _addresses(*values):
    found = []
    for _, address in getaddresses([value for value in values if value]):
        address = address.strip().lower()
        if EMAIL_RE.match(address) and address not in found:
            found.append(address)
    return found


def default_recipients(headers, own_email):
    """Reply-all sin el propio buzón: Para = remitente (o destinatarios si el remitente soy yo)."""
    own = own_email.lower()
    sender = _addresses(headers.get("reply-to") or headers.get("from"))
    original_to = _addresses(headers.get("to"))
    original_cc = _addresses(headers.get("cc"))
    if own in _addresses(headers.get("from")):
        to = [address for address in original_to if address != own] or original_to
        rest = original_cc
    else:
        to = sender
        rest = original_to + original_cc
    cc = [address for address in dict.fromkeys(rest) if address != own and address not in to]
    return to, cc


def _reply_subject(subject):
    subject = " ".join(subject.split())
    return subject if subject.lower().startswith("re:") else f"Re: {subject}"


def _body(cb_number, tracking_number):
    return (
        "Hola,\n\n"
        f"Adjuntamos la guía y las etiquetas FedEx del envío {cb_number}.\n"
        f"Número de guía: {tracking_number}.\n\n"
        "Saludos."
    )


def _shipment_with_labels(company_id, cb_number):
    shipment = FedexShipment.objects.filter(
        company_id=company_id, cb_number=cb_number, status=FedexShipment.Status.CREATED
    ).prefetch_related("labels").first()
    if shipment is None:
        raise ReplyError("No hay una guía FedEx creada para ese CB.", 404)
    labels = []
    total = 0
    for label in shipment.labels.all():
        content = bytes(label.content)
        total += len(content)
        if (
            not content.startswith(b"%PDF-")
            or len(content) > MAX_LABEL_BYTES
            or total > MAX_TOTAL_BYTES
        ):
            raise ReplyError("Las etiquetas almacenadas no son válidas o exceden el límite.", 409)
        labels.append((label.file_name, content))
    if not labels:
        raise ReplyError("Este envío no tiene etiquetas PDF almacenadas para adjuntar.", 409)
    return shipment, labels


def _connection_for_send(company_id, user):
    connection = GmailConnection.objects.filter(company_id=company_id, user=user).first()
    if not connection:
        raise ReplyError("Conecta tu cuenta Gmail individual antes de responder.", 409)
    if GMAIL_SEND_SCOPE not in connection.scopes.split():
        raise ReplyError(
            "Tu conexión Gmail solo tiene permiso de lectura. "
            "Vuelve a conectar Gmail para autorizar el envío.",
            409,
        )
    if not _oauth_configured():
        raise ReplyError("OAuth de Gmail no está configurado.", 503)
    return connection


def _fetch_source_message(access_token, message_id, cb_number):
    response = requests.get(
        f"{GMAIL_API_URL}/users/me/messages/{message_id}",
        params={"format": "metadata", "metadataHeaders": METADATA_HEADERS},
        headers={"Authorization": f"Bearer {access_token}"},
        timeout=OAUTH_TIMEOUT,
    )
    if response.status_code == 404:
        raise ReplyError("El mensaje seleccionado ya no existe en Gmail.", 404)
    response.raise_for_status()
    message = response.json()
    headers = _header_map(message.get("payload", {}).get("headers", []))
    thread_id = message.get("threadId")
    if cb_number.casefold() not in headers.get("subject", "").casefold():
        raise ReplyError("El mensaje seleccionado no corresponde a este CB.", 409)
    if not isinstance(thread_id, str) or not MESSAGE_ID_RE.match(thread_id):
        raise ReplyError("Gmail no devolvió la conversación del mensaje.", 502)
    if not headers.get("message-id"):
        raise ReplyError("El mensaje seleccionado no tiene Message-ID para responder.", 409)
    return headers, thread_id


def _parse_common(request):
    company_id = _company_and_user(request)
    source = request.data if request.method == "POST" else request.query_params
    cb_number = str(source.get("cb_number") or "").strip().upper()
    message_id = str(source.get("message_id") or "").strip()
    if not CB_RE.match(cb_number):
        raise ReplyError("CB inválido (formato S#########).")
    if not MESSAGE_ID_RE.match(message_id):
        raise ReplyError("Mensaje de Gmail inválido.")
    return company_id, cb_number, message_id


def _gmail_error(error):
    code = error.response.status_code if error.response is not None else None
    if code in (401, 403):
        return ReplyError(
            "Google rechazó el acceso. Vuelve a conectar Gmail y autoriza el envío.", 409
        )
    return ReplyError("Gmail no pudo completar la operación.", 502)


class GmailReplyPreviewView(APIView):
    permission_classes = [IsAuthenticated, CanAccessQuotes]

    def get(self, request):
        try:
            company_id, cb_number, message_id = _parse_common(request)
            shipment, labels = _shipment_with_labels(company_id, cb_number)
            connection = _connection_for_send(company_id, request.user)
            access_token = _refresh_access_token(connection)
            headers, thread_id = _fetch_source_message(access_token, message_id, cb_number)
        except ReplyError as error:
            return Response({"detail": error.detail}, status=error.code)
        except requests.HTTPError as error:
            reply_error = _gmail_error(error)
            return Response({"detail": reply_error.detail}, status=reply_error.code)
        except requests.RequestException:
            return Response({"detail": "No se pudo consultar Gmail."}, status=502)
        except ValueError as error:
            return Response({"detail": str(error)}, status=503)
        to, cc = default_recipients(headers, connection.email_address)
        existing = GmailReply.objects.filter(shipment=shipment).exclude(
            status=GmailReply.Status.FAILED
        ).first()
        return Response({
            "thread_id": thread_id,
            "subject": _reply_subject(headers.get("subject", "")),
            "to": to,
            "cc": cc,
            "body": _body(cb_number, shipment.tracking_number),
            "attachments": [name for name, _ in labels],
            "existing_reply": {
                "status": existing.status,
                "created_at": existing.created_at,
            } if existing else None,
        })


class GmailReplySendView(APIView):
    permission_classes = [IsAuthenticated, CanAccessQuotes]

    def post(self, request):
        try:
            return self._send(request)
        except ReplyError as error:
            return Response({"detail": error.detail}, status=error.code)

    def _recipients(self, request, headers, own_email):
        allowed = set(
            _addresses(headers.get("reply-to"), headers.get("from"), headers.get("to"),
                       headers.get("cc"))
        ) | {own_email.lower()}
        selected = {}
        for field in ("to", "cc"):
            values = request.data.get(field)
            if not isinstance(values, list) or len(values) > MAX_RECIPIENTS:
                raise ReplyError("Destinatarios inválidos.")
            selected[field] = _addresses(*[v for v in values if isinstance(v, str)])
            if len(selected[field]) != len(values):
                raise ReplyError("Destinatarios inválidos.")
        if not selected["to"]:
            raise ReplyError("Debe quedar al menos un destinatario en Para.")
        selected["cc"] = [a for a in selected["cc"] if a not in selected["to"]]
        if not set(selected["to"] + selected["cc"]) <= allowed:
            raise ReplyError(
                "Solo puedes responder a personas que ya participan en el mensaje.", 403
            )
        return selected["to"], selected["cc"]

    def _send(self, request):
        company_id, cb_number, message_id = _parse_common(request)
        shipment, labels = _shipment_with_labels(company_id, cb_number)
        connection = _connection_for_send(company_id, request.user)
        try:
            access_token = _refresh_access_token(connection)
            headers, thread_id = _fetch_source_message(access_token, message_id, cb_number)
        except requests.HTTPError as error:
            raise _gmail_error(error)
        except requests.RequestException:
            raise ReplyError("No se pudo consultar Gmail; no se envió nada.", 502)
        except ValueError as error:
            raise ReplyError(str(error), 503)
        to, cc = self._recipients(request, headers, connection.email_address)

        parent_id = headers["message-id"]
        message = EmailMessage()
        message["To"] = ", ".join(formataddr(("", a)) for a in to)
        if cc:
            message["Cc"] = ", ".join(formataddr(("", a)) for a in cc)
        message["Subject"] = _reply_subject(headers.get("subject", ""))
        message["In-Reply-To"] = parent_id
        message["References"] = " ".join(
            part for part in (headers.get("references", "").strip(), parent_id) if part
        )
        message.set_content(_body(cb_number, shipment.tracking_number))
        for name, content in labels:
            message.add_attachment(
                content, maintype="application", subtype="pdf", filename=name
            )
        raw = base64.urlsafe_b64encode(message.as_bytes()).decode("ascii")

        try:
            with transaction.atomic():
                reply = GmailReply.objects.create(
                    company_id=company_id,
                    user=request.user,
                    shipment=shipment,
                    cb_number=cb_number,
                    sender_email=connection.email_address,
                    thread_id=thread_id,
                    source_message_id=message_id,
                    to_addresses=to,
                    cc_addresses=cc,
                    status=GmailReply.Status.SENDING,
                )
        except IntegrityError:
            raise ReplyError(
                "Ya existe una respuesta enviada o por verificar para esta guía. "
                "Revisa Gmail antes de intentar de nuevo.",
                409,
            )

        try:
            response = requests.post(
                f"{GMAIL_API_URL}/users/me/messages/send",
                json={"raw": raw, "threadId": thread_id},
                headers={"Authorization": f"Bearer {access_token}"},
                timeout=OAUTH_TIMEOUT,
            )
            response.raise_for_status()
            sent_id = str(response.json().get("id", ""))[:64]
        except requests.HTTPError as error:
            code = error.response.status_code if error.response is not None else 0
            definitive = 400 <= code < 500 and code != 429
            reply.status = GmailReply.Status.FAILED if definitive else GmailReply.Status.UNCERTAIN
            reply.error_detail = f"Gmail respondió {code}."
            reply.save(update_fields=["status", "error_detail", "updated_at"])
            logger.warning("Gmail reply %s rejected with %s.", reply.pk, code)
            if definitive:
                raise ReplyError("Gmail rechazó el envío; no se envió la respuesta.", 502)
            raise ReplyError(
                "Gmail no confirmó el resultado. Revisa la carpeta Enviados antes de reintentar.",
                502,
            )
        except (requests.RequestException, ValueError):
            reply.status = GmailReply.Status.UNCERTAIN
            reply.error_detail = "Sin confirmación de Gmail."
            reply.save(update_fields=["status", "error_detail", "updated_at"])
            logger.warning("Gmail reply %s has an uncertain result.", reply.pk)
            raise ReplyError(
                "Gmail no confirmó el resultado. Revisa la carpeta Enviados antes de reintentar.",
                502,
            )

        reply.status = GmailReply.Status.SENT
        reply.gmail_message_id = sent_id
        reply.save(update_fields=["status", "gmail_message_id", "updated_at"])
        return Response({"sent": True, "thread_id": thread_id, "to": to, "cc": cc})
