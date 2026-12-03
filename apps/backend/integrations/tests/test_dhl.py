from unittest.mock import patch

import requests
from django.test import TestCase, override_settings
from rest_framework.test import APIRequestFactory, force_authenticate

from accounts.models import Membership, Role, User
from companies.models import Company
from integrations.dhl import TEST_RATES_URL, DhlNotificationPreferencesView, DhlRatesView


@override_settings(
    DHL_EXPRESS_TEST_API_KEY="test-key",
    DHL_EXPRESS_TEST_SECRET_KEY="test-secret",
    DHL_EXPRESS_TEST_ACCOUNT_NUMBER="123456789",
)
class DhlTests(TestCase):
    def setUp(self):
        self.company = Company.objects.create(legal_name="Company A", slug="dhl-test-a")
        self.user = User.objects.create_user(email="operator@example.test", password="test")
        Membership.objects.create(user=self.user, company=self.company, role=Role.OPERATOR)
        self.factory = APIRequestFactory()
        self.headers = {"HTTP_X_COMPANY_ID": str(self.company.id)}
        self.data = {
            "planned_date_time": "2026-12-10T10:00:00 GMT-06:00",
            "sender": {"country_code": "US", "postal_code": "78701", "city": "Austin"},
            "recipient": {"country_code": "MX", "postal_code": "64000", "city": "Monterrey"},
            "packages": [{
                "quantity": 2, "weight": 2, "weight_units": "LB",
                "length": 10, "width": 5, "height": 4, "dimension_units": "IN",
            }],
            "is_customs_declarable": True,
            "declared_value": "100.00",
            "declared_currency": "USD",
        }

    def request(self, method, data=None, company=None):
        headers = {"HTTP_X_COMPANY_ID": str((company or self.company).id)}
        request = getattr(self.factory, method)("/", data or {}, format="json", **headers)
        force_authenticate(request, user=self.user)
        return request

    @patch("integrations.dhl.requests.post")
    def test_sandbox_rates_multi_package_and_conversion(self, post):
        post.return_value.status_code = 200
        post.return_value.json.return_value = {"products": [{
            "productCode": "P", "totalPrice": [{"price": 25, "priceCurrency": "USD"}],
            "deliveryCapabilities": {
                "estimatedDeliveryDateAndTime": "2026-12-11T12:00:00",
                "totalTransitDays": 1,
            },
            "unrelated": "not returned",
        }]}
        response = DhlRatesView.as_view()(self.request("post", self.data))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["products"][0]["productCode"], "P")
        self.assertEqual(response.data["products"][0]["totalPrice"][0]["price"], 25)
        self.assertEqual(
            response.data["products"][0]["deliveryCapabilities"]["totalTransitDays"], 1
        )
        self.assertNotIn("unrelated", response.data["products"][0])
        self.assertEqual(post.call_args.args[0], TEST_RATES_URL)
        kwargs = post.call_args.kwargs
        self.assertFalse(kwargs["allow_redirects"])
        self.assertEqual(kwargs["auth"], ("test-key", "test-secret"))
        payload = kwargs["json"]
        self.assertEqual(payload["accounts"][0]["number"], "123456789")
        self.assertEqual(len(payload["packages"]), 2)
        self.assertAlmostEqual(payload["packages"][0]["weight"], 0.90718474)
        self.assertEqual(payload["packages"][0]["dimensions"]["length"], 25.4)
        self.assertEqual(payload["monetaryAmount"][0]["value"], 100)

    @patch("integrations.dhl.requests.post")
    def test_invalid_route_and_invalid_time_do_not_call_dhl(self, post):
        self.data["recipient"]["country_code"] = "CA"
        self.assertEqual(DhlRatesView.as_view()(self.request("post", self.data)).status_code, 400)
        self.data["recipient"]["country_code"] = "MX"
        self.data["planned_date_time"] = "2026-99-99T10:00:00 GMT-06:00"
        self.assertEqual(DhlRatesView.as_view()(self.request("post", self.data)).status_code, 400)
        post.assert_not_called()

    @patch("integrations.dhl.requests.post")
    def test_upstream_errors_are_reported_without_secrets(self, post):
        error_response = requests.Response()
        error_response.status_code = 401
        post.return_value.raise_for_status.side_effect = requests.HTTPError(
            response=error_response
        )
        response = DhlRatesView.as_view()(self.request("post", self.data))
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.data["upstream_status"], 401)
        self.assertNotIn("test-secret", str(response.data))
        self.assertNotIn("123456789", str(response.data))

    @patch("integrations.dhl.requests.post")
    def test_malformed_provider_response_is_not_reported_as_success(self, post):
        post.return_value.status_code = 200
        post.return_value.json.return_value = {"message": "unexpected"}
        response = DhlRatesView.as_view()(self.request("post", self.data))
        self.assertEqual(response.status_code, 502)

    @override_settings(DHL_EXPRESS_TEST_API_KEY="")
    @patch("integrations.dhl.requests.post")
    def test_missing_credentials_never_calls_dhl(self, post):
        response = DhlRatesView.as_view()(self.request("post", self.data))
        self.assertEqual(response.status_code, 503)
        post.assert_not_called()

    def test_preferences_are_scoped_by_company_and_separate_from_fedex(self):
        def recipient(email):
            return {
                "email": email, "created": False, "received": False,
                "delivery_estimate": False, "delivered": False,
            }

        data = {
            "sender": recipient("sender@example.test"),
            "recipient": recipient("receiver@example.test"),
            "other": recipient("uslogistics@globalpackcenter.com"),
            "requester": recipient("requester@example.test"),
        }
        response = DhlNotificationPreferencesView.as_view()(
            self.request("put", data), cb_number="S123456789"
        )
        self.assertEqual(response.status_code, 200)
        other = Company.objects.create(legal_name="Company B", slug="dhl-test-b")
        Membership.objects.create(user=self.user, company=other, role=Role.OPERATOR)
        response = DhlNotificationPreferencesView.as_view()(
            self.request("get", company=other), cb_number="S123456789"
        )
        self.assertIsNone(response.data["preferences"])
