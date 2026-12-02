import base64
from datetime import date
from email import message_from_bytes, policy
from unittest.mock import Mock, patch

import requests
from cryptography.fernet import Fernet
from django.test import TestCase, override_settings
from rest_framework.test import APIRequestFactory, force_authenticate

from accounts.models import Membership, Role, User
from companies.models import Company
from integrations.gmail import GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE
from integrations.gmail_reply import (
    GmailReplyPreviewView,
    GmailReplySendView,
    default_recipients,
)
from integrations.models import FedexShipment, FedexShipmentLabel, GmailConnection, GmailReply

CB = "S123456789"
SOURCE = {
    "id": "msg1",
    "threadId": "thread1",
    "payload": {"headers": [
        {"name": "Subject", "value": f"Prueba GPC - {CB}"},
        {"name": "From", "value": "Operador <operator@gmail.com>"},
        {"name": "To", "value": "operator@gmail.com"},
        {"name": "Cc", "value": "uno@example.test, Dos <dos@example.test>"},
        {"name": "Message-ID", "value": "<first@mail.test>"},
        {"name": "References", "value": "<root@mail.test>"},
    ]},
}


class GmailReplyTests(TestCase):
    def setUp(self):
        self.company = Company.objects.create(legal_name="Company A", slug="reply-a")
        self.user = User.objects.create_user(email="operator@example.test", password="x")
        Membership.objects.create(user=self.user, company=self.company, role=Role.OPERATOR)
        self.headers = {"HTTP_X_COMPANY_ID": str(self.company.id)}
        self.key = Fernet.generate_key().decode()
        self.settings = override_settings(
            GOOGLE_GMAIL_CLIENT_ID="id",
            GOOGLE_GMAIL_CLIENT_SECRET="secret",
            GOOGLE_GMAIL_REDIRECT_URI="http://localhost:3000/cb",
            GOOGLE_GMAIL_TOKEN_ENCRYPTION_KEY=self.key,
        )
        self.settings.enable()
        self.connection = GmailConnection.objects.create(
            company=self.company, user=self.user, email_address="operator@gmail.com",
            encrypted_refresh_token=Fernet(self.key).encrypt(b"refresh"),
            scopes=f"{GMAIL_READ_SCOPE} {GMAIL_SEND_SCOPE}",
        )
        self.shipment = FedexShipment.objects.create(
            company=self.company, cb_number=CB, created_by=self.user, status="created",
            ship_date=date(2026, 12, 2), service_type="FEDEX_2_DAY",
            pickup_type="DROPOFF_AT_FEDEX_LOCATION", tracking_number="123456789012",
            shipment_data={},
        )
        FedexShipmentLabel.objects.create(
            shipment=self.shipment, file_name="label.pdf", content=b"%PDF-1.4 test"
        )

    def tearDown(self):
        self.settings.disable()

    def call(self, view, method, data):
        factory = APIRequestFactory()
        request = getattr(factory, method)("/", data, format="json", **self.headers)
        force_authenticate(request, user=self.user)
        return view.as_view()(request)

    def payload(self, **extra):
        data = {
            "cb_number": CB, "message_id": "msg1",
            "to": ["operator@gmail.com"], "cc": ["uno@example.test"],
        }
        data.update(extra)
        return data

    def run_send(self, data, send_side_effect=None):
        with (
            patch("integrations.gmail_reply._refresh_access_token", return_value="access"),
            patch("integrations.gmail_reply.requests.get") as get,
            patch("integrations.gmail_reply.requests.post") as send_post,
        ):
            get.return_value = Mock(status_code=200, json=lambda: SOURCE)
            send_post.return_value.json.return_value = {"id": "sent1"}
            if send_side_effect:
                send_post.side_effect = send_side_effect
            response = self.call(GmailReplySendView, "post", data)
        return response, send_post

    def test_default_recipients_when_sender_is_me_and_not(self):
        headers = {
            "from": "me@gmail.com", "to": "me@gmail.com", "cc": "a@x.test, b@x.test",
        }
        self.assertEqual(
            default_recipients(headers, "me@gmail.com"),
            (["me@gmail.com"], ["a@x.test", "b@x.test"]),
        )
        headers = {"from": "Bcs <bcs@x.test>", "to": "me@gmail.com, c@x.test", "cc": "a@x.test"}
        self.assertEqual(
            default_recipients(headers, "me@gmail.com"),
            (["bcs@x.test"], ["c@x.test", "a@x.test"]),
        )

    def test_preview_requires_send_scope(self):
        self.connection.scopes = GMAIL_READ_SCOPE
        self.connection.save()
        response = self.call(
            GmailReplyPreviewView, "get", {"cb_number": CB, "message_id": "msg1"}
        )
        self.assertEqual(response.status_code, 409)

    def test_send_replies_in_thread_with_headers_and_label(self):
        response, send_post = self.run_send(self.payload())
        self.assertEqual(response.status_code, 200)
        body = send_post.call_args.kwargs["json"]
        self.assertEqual(body["threadId"], "thread1")
        mime = message_from_bytes(base64.urlsafe_b64decode(body["raw"]), policy=policy.default)
        self.assertEqual(mime["In-Reply-To"], "<first@mail.test>")
        self.assertEqual(mime["References"], "<root@mail.test> <first@mail.test>")
        self.assertEqual(mime["Subject"], f"Re: Prueba GPC - {CB}")
        self.assertEqual(mime["To"], "operator@gmail.com")
        self.assertEqual(mime["Cc"], "uno@example.test")
        names = [part.get_filename() for part in mime.iter_attachments()]
        self.assertEqual(names, ["label.pdf"])
        reply = GmailReply.objects.get()
        self.assertEqual(reply.status, "sent")
        self.assertEqual(reply.gmail_message_id, "sent1")
        self.assertEqual(reply.cc_addresses, ["uno@example.test"])

    def test_rejects_recipient_not_in_original_message(self):
        response, send_post = self.run_send(self.payload(cc=["intruso@example.test"]))
        self.assertEqual(response.status_code, 403)
        send_post.assert_not_called()
        self.assertFalse(GmailReply.objects.exists())

    def test_requires_a_to_recipient(self):
        response, send_post = self.run_send(self.payload(to=[]))
        self.assertEqual(response.status_code, 400)
        send_post.assert_not_called()

    def test_second_send_is_blocked_after_success(self):
        self.run_send(self.payload())
        response, send_post = self.run_send(self.payload())
        self.assertEqual(response.status_code, 409)
        send_post.assert_not_called()

    def test_timeout_is_uncertain_and_blocks_retry(self):
        response, _ = self.run_send(self.payload(), requests.Timeout())
        self.assertEqual(response.status_code, 502)
        self.assertEqual(GmailReply.objects.get().status, "uncertain")
        response, send_post = self.run_send(self.payload())
        self.assertEqual(response.status_code, 409)
        send_post.assert_not_called()

    def test_definitive_rejection_allows_retry(self):
        error = requests.HTTPError(response=Mock(status_code=400))
        response, _ = self.run_send(self.payload(), error)
        self.assertEqual(response.status_code, 502)
        self.assertEqual(GmailReply.objects.get().status, "failed")
        response, _ = self.run_send(self.payload())
        self.assertEqual(response.status_code, 200)

    def test_send_requires_send_scope_and_matching_cb(self):
        self.connection.scopes = GMAIL_READ_SCOPE
        self.connection.save()
        response, send_post = self.run_send(self.payload())
        self.assertEqual(response.status_code, 409)
        send_post.assert_not_called()
