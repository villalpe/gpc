from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlparse

import requests
from cryptography.fernet import Fernet
from django.test import TestCase, override_settings
from rest_framework.test import APIRequestFactory, force_authenticate

from accounts.models import Membership, Role, User
from companies.models import Company
from integrations.gmail import (
    GmailConnectionView,
    GmailOAuthCallbackView,
    GmailOAuthStartView,
    GmailSearchView,
)
from integrations.models import GmailConnection, GmailOAuthAttempt


class GmailIntegrationTests(TestCase):
    def setUp(self):
        self.company = Company.objects.create(legal_name="Company A", slug="gmail-a")
        self.user = User.objects.create_user(email="operator@example.test", password="test")
        Membership.objects.create(user=self.user, company=self.company, role=Role.OPERATOR)
        self.headers = {"HTTP_X_COMPANY_ID": str(self.company.id)}
        self.factory = APIRequestFactory()
        self.key = Fernet.generate_key().decode()
        self.oauth_settings = override_settings(
            GOOGLE_GMAIL_CLIENT_ID="client-id",
            GOOGLE_GMAIL_CLIENT_SECRET="client-secret",
            GOOGLE_GMAIL_REDIRECT_URI="http://localhost:3000/api/gmail/oauth/callback",
            GOOGLE_GMAIL_TOKEN_ENCRYPTION_KEY=self.key,
        )
        self.oauth_settings.enable()

    def tearDown(self):
        self.oauth_settings.disable()

    def request(self, method, data=None, user=None, query_string=""):
        request = getattr(self.factory, method)(
            f"/{query_string}", data or {}, format="json", **self.headers
        )
        force_authenticate(request, user=user or self.user)
        return request

    def test_oauth_start_creates_short_lived_user_scoped_state(self):
        response = GmailOAuthStartView.as_view()(self.request("post"))
        self.assertEqual(response.status_code, 200)
        params = parse_qs(urlparse(response.data["authorization_url"]).query)
        self.assertEqual(params["scope"], [
            "https://www.googleapis.com/auth/gmail.readonly "
            "https://www.googleapis.com/auth/gmail.send"
        ])
        self.assertEqual(
            params["redirect_uri"], ["http://localhost:3000/api/gmail/oauth/callback"]
        )
        self.assertEqual(params["access_type"], ["offline"])
        self.assertEqual(GmailOAuthAttempt.objects.count(), 1)

    def test_callback_consumes_state_and_encrypts_refresh_token(self):
        started = GmailOAuthStartView.as_view()(self.request("post"))
        state = parse_qs(urlparse(started.data["authorization_url"]).query)["state"][0]
        with (
            patch("integrations.gmail.requests.post") as post,
            patch("integrations.gmail.requests.get") as get,
        ):
            post.return_value.json.return_value = {
                "access_token": "access-secret",
                "refresh_token": "refresh-secret",
            }
            get.return_value.json.return_value = {"emailAddress": "operator@gmail.com"}
            request = self.request("post", {"state": state, "code": "one-time-code"})
            response = GmailOAuthCallbackView.as_view()(request)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["email_address"], "operator@gmail.com")
        connection = GmailConnection.objects.get(company=self.company, user=self.user)
        self.assertNotIn(b"refresh-secret", bytes(connection.encrypted_refresh_token))
        token = Fernet(self.key).decrypt(bytes(connection.encrypted_refresh_token))
        self.assertEqual(token, b"refresh-secret")
        attempt = GmailOAuthAttempt.objects.get()
        self.assertIsNotNone(attempt.used_at)
        request = self.request("post", {"state": state, "code": "replay"})
        self.assertEqual(GmailOAuthCallbackView.as_view()(request).status_code, 400)

    def test_connection_status_is_per_user_and_company(self):
        response = GmailConnectionView.as_view()(self.request("get"))
        self.assertFalse(response.data["connected"])
        GmailConnection.objects.create(
            company=self.company, user=self.user, email_address="operator@gmail.com",
            encrypted_refresh_token=Fernet(self.key).encrypt(b"refresh"),
        )
        response = GmailConnectionView.as_view()(self.request("get"))
        self.assertTrue(response.data["connected"])
        self.assertEqual(response.data["email_address"], "operator@gmail.com")
        another = User.objects.create_user(email="other@example.test", password="test")
        Membership.objects.create(user=another, company=self.company, role=Role.OPERATOR)
        response = GmailConnectionView.as_view()(self.request("get", user=another))
        self.assertFalse(response.data["connected"])

    def test_search_requires_valid_cb_and_own_connection(self):
        response = GmailSearchView.as_view()(
            self.request("get", query_string="?cb_number=invalid")
        )
        self.assertEqual(response.status_code, 400)
        response = GmailSearchView.as_view()(
            self.request("get", query_string="?cb_number=S123456789")
        )
        self.assertEqual(response.status_code, 409)

    def test_search_asks_to_reconnect_when_token_refresh_is_rejected(self):
        GmailConnection.objects.create(
            company=self.company, user=self.user, email_address="operator@gmail.com",
            encrypted_refresh_token=Fernet(self.key).encrypt(b"refresh"),
        )
        rejected = Mock(status_code=400, url="https://oauth2.googleapis.com/token")
        with patch("integrations.gmail.requests.post") as post:
            post.return_value.raise_for_status.side_effect = requests.HTTPError(response=rejected)
            response = GmailSearchView.as_view()(
                self.request("get", query_string="?cb_number=S123456789")
            )
        self.assertEqual(response.status_code, 409)

    def test_search_returns_thread_messages_with_cc_and_snippet_without_body(self):
        GmailConnection.objects.create(
            company=self.company, user=self.user, email_address="operator@gmail.com",
            encrypted_refresh_token=Fernet(self.key).encrypt(b"refresh"),
        )
        with (
            patch("integrations.gmail.requests.post") as post,
            patch("integrations.gmail.requests.get") as get,
        ):
            post.return_value.json.return_value = {"access_token": "access"}
            list_response = Mock()
            list_response.json.return_value = {
                    "messages": [
                        {"id": "message-1", "threadId": "thread-1"},
                        {"id": "message-2", "threadId": "thread-1"},
                    ]
                }
            thread_response = Mock()
            thread_response.json.return_value = {
                    "id": "thread-1",
                    "messages": [
                        {
                            "id": "message-1",
                            "snippet": "Solicitud de prueba",
                            "payload": {"headers": [
                                {"name": "Subject", "value": "Prueba GPC - S123456789"},
                                {"name": "From", "value": "BCS <bcs@example.test>"},
                                {"name": "To", "value": "GPC <gpc@example.test>"},
                                {"name": "Cc", "value": "copia@example.test"},
                                {"name": "Date", "value": "Tue, 02 Dec 2026 10:00:00 -0600"},
                                {"name": "Message-ID", "value": "<first@example.test>"},
                            ]},
                        },
                        {
                            "id": "message-2",
                            "snippet": "Respuesta",
                            "payload": {"headers": [
                                {"name": "Subject", "value": "Re: Prueba GPC - S123456789"},
                                {"name": "From", "value": "GPC <gpc@example.test>"},
                                {"name": "To", "value": "BCS <bcs@example.test>"},
                            ]},
                        },
                    ],
                }
            get.side_effect = [list_response, thread_response]
            response = GmailSearchView.as_view()(
                self.request("get", query_string="?cb_number=S123456789")
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data["threads"]), 1)
        self.assertEqual(len(response.data["threads"][0]["messages"]), 2)
        first = response.data["threads"][0]["messages"][0]
        self.assertEqual(first["cc"], "copia@example.test")
        self.assertEqual(first["message_id"], "<first@example.test>")
        self.assertNotIn("body", first)
        self.assertEqual(get.call_args_list[0].kwargs["params"]["q"], "subject:S123456789")
