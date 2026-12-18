from unittest.mock import patch

from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from accounts.models import User
from companies.models import Company
from integrations.models import FedexCommodityTemplate, FedexNotificationPreferences, FedexShipment
from integrations.views import FedexCommodityTemplatesView, FedexShipmentTemplatesView


@patch("integrations.views.CanAccessQuotes.has_permission", return_value=True)
@patch("integrations.views.can_view_price", return_value=True)
class FedexTemplateTests(TestCase):
    def setUp(self):
        self.company = Company.objects.create(legal_name="Company A", slug="templates-a")
        self.other = Company.objects.create(legal_name="Company B", slug="templates-b")
        self.user = User.objects.create_user(email="operator@example.test", password="test")
        self.factory = APIRequestFactory()
        self.party = {
            "company_name": "Company", "person_name": "Person", "phone_number": "555",
            "email_address": "person@example.test", "street_lines": ["1 Main"],
            "city": "Austin", "state": "TX", "postal_code": "78701", "country_code": "US",
        }
        self.package = {
            "quantity": 1, "weight": "2", "weight_units": "LB",
            "length": "10", "width": "8", "height": "4", "dimension_units": "IN",
            "customs_items": [{"description": "must not be copied"}],
        }
        self.commodity = {
            "description": "Plastic organizer", "hs_code": "392610", "origin_country": "CN",
            "quantity": 1, "weight": "1.000", "weight_units": "LB", "unit_price": "10.00",
            "customs_value": "10.00", "customs_currency": "USD",
        }

    def request(self, method="get", data=None):
        request = getattr(self.factory, method)("/", data or {}, format="json")
        force_authenticate(request, user=self.user)
        return request

    def shipment(self, company, number, street="1 Main", status="created"):
        sender = {**self.party, "street_lines": [street]}
        return FedexShipment.objects.create(
            company=company, cb_number=number, status=status, ship_date="2026-12-01",
            service_type="FEDEX_2_DAY", pickup_type="DROPOFF_AT_FEDEX_LOCATION",
            shipment_data={
                "sender": sender, "recipient": self.party, "packages": [self.package],
                "payment_account_number": "secret", "commercial_invoice": "secret",
            },
        )

    def test_latest_per_name_and_address_is_scoped_and_excludes_secrets(self, _price, _access):
        self.shipment(self.company, "S000000001")
        latest = self.shipment(self.company, "S000000002", street="  1 MAIN  ")
        self.shipment(self.company, "S000000003", street="2 Main")
        self.shipment(self.company, "S000000004", status="failed")
        self.shipment(self.other, "S000000005", street="other")
        with patch("integrations.views.get_active_company_id", return_value=self.company.id):
            response = FedexShipmentTemplatesView.as_view()(self.request())
        self.assertEqual(response.status_code, 200)
        self.assertEqual({x["cb_number"] for x in response.data["templates"]},
                         {"S000000002", "S000000003"})
        item = next(x for x in response.data["templates"] if x["id"] == latest.id)
        self.assertIsNone(item["preferences"])
        self.assertNotIn("customs_items", item["packages"][0])
        self.assertNotIn("secret", str(response.data))

    def test_commodity_templates_validate_and_are_company_scoped(self, _price, _access):
        FedexCommodityTemplate.objects.create(
            company=self.other, name="Other company", commodity=self.commodity
        )
        with patch("integrations.views.get_active_company_id", return_value=self.company.id):
            bad = FedexCommodityTemplatesView.as_view()(
                self.request("post", {"name": "Bad", "commodity": {}})
            )
            created = FedexCommodityTemplatesView.as_view()(
                self.request("post", {"name": "Office", "commodity": self.commodity})
            )
            listed = FedexCommodityTemplatesView.as_view()(self.request())
        self.assertEqual(bad.status_code, 400)
        self.assertEqual(created.status_code, 201)
        self.assertEqual([x["name"] for x in listed.data["templates"]], ["Office"])

    def test_valid_preference_snapshot_is_returned_with_shipment(self, _price, _access):
        shipment = self.shipment(self.company, "S000000001")
        flags = {"created": True, "received": False, "delivery_estimate": False, "delivered": False}
        preferences = {
            key: {"email": email, **flags}
            for key, email in {
                "sender": "sender@example.test", "recipient": "recipient@example.test",
                "other": "uslogistics@globalpackcenter.com", "requester": "user@example.test",
            }.items()
        }
        shipment.shipment_data["notification_preferences"] = preferences
        shipment.save(update_fields=["shipment_data"])
        with patch("integrations.views.get_active_company_id", return_value=self.company.id):
            response = FedexShipmentTemplatesView.as_view()(self.request())
        self.assertEqual(response.data["templates"][0]["preferences"], preferences)
        self.assertEqual(response.data["templates"][0]["preferences_source"], "snapshot")

    def test_legacy_preferences_are_identified_as_current_saved_values(self, _price, _access):
        self.shipment(self.company, "S000000001")
        flags = {"created": True, "received": False, "delivery_estimate": False, "delivered": False}
        preferences = {
            key: {"email": email, **flags}
            for key, email in {
                "sender": "sender@example.test", "recipient": "recipient@example.test",
                "other": "uslogistics@globalpackcenter.com", "requester": "user@example.test",
            }.items()
        }
        FedexNotificationPreferences.objects.create(
            company=self.company, cb_number="S000000001", preferences=preferences
        )
        with patch("integrations.views.get_active_company_id", return_value=self.company.id):
            response = FedexShipmentTemplatesView.as_view()(self.request())
        self.assertEqual(response.data["templates"][0]["preferences"], preferences)
        self.assertEqual(response.data["templates"][0]["preferences_source"], "saved")

    def test_unauthorized_cannot_read_company_templates(self, _price, _access):
        with (
            patch("integrations.views.get_active_company_id", return_value=self.company.id),
            patch("integrations.views.can_view_price", return_value=False),
        ):
            response = FedexShipmentTemplatesView.as_view()(self.request())
        self.assertEqual(response.status_code, 403)
