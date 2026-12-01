import base64
from datetime import date

from cryptography.fernet import Fernet
from django.test import TestCase, override_settings
from rest_framework.test import APIRequestFactory, force_authenticate

from accounts.models import Membership, Role, User
from companies.models import Company
from integrations.fedex_payers import FedexSavedPayersView, decrypt_payer
from integrations.manual_shipments import ManualShipmentProofView, ManualShipmentView
from integrations.models import CargobaseManualShipment, FedexSavedPayer, FedexShipment


class ManualShipmentsTests(TestCase):
    def setUp(self):
        self.company = Company.objects.create(legal_name="Company A", slug="manual-a")
        self.other = Company.objects.create(legal_name="Company B", slug="manual-b")
        self.user = User.objects.create_user(email="manual@example.test", password="test")
        Membership.objects.create(user=self.user, company=self.company, role=Role.OPERATOR)
        self.headers = {"HTTP_X_COMPANY_ID": str(self.company.id)}
        self.factory = APIRequestFactory()
        self.payload = {
            "cb_number": "S123456789",
            "quote_reference": "Q1",
            "freight": "On board courier (OBC)",
            "quote_title": "Other",
        }

    def request(self, method, data=None, headers=None):
        request = getattr(self.factory, method)(
            "/", data or {}, format="json", **(headers or self.headers)
        )
        force_authenticate(request, user=self.user)
        return request

    def test_either_matching_field_and_duplicate(self):
        response = ManualShipmentView.as_view()(self.request("post", self.payload))
        self.assertEqual(response.status_code, 201)
        response = ManualShipmentView.as_view()(self.request("post", self.payload))
        self.assertEqual(response.status_code, 409)
        self.payload.update(
            cb_number="S987654321", freight="Other", quote_title="Hand Carry & Ground Expedite"
        )
        response = ManualShipmentView.as_view()(self.request("post", self.payload))
        self.assertEqual(response.status_code, 201)
        self.payload.update(cb_number="S000000001", quote_title="Other")
        response = ManualShipmentView.as_view()(self.request("post", self.payload))
        self.assertEqual(response.status_code, 400)

    def test_existing_fedex_shipment_blocks_manual_save(self):
        FedexShipment.objects.create(
            company=self.company, cb_number=self.payload["cb_number"], created_by=self.user,
            status=FedexShipment.Status.CREATED, ship_date=date(2026, 12, 1),
            service_type="FEDEX_2_DAY", pickup_type="DROPOFF_AT_FEDEX_LOCATION", shipment_data={},
        )
        response = ManualShipmentView.as_view()(self.request("post", self.payload))
        self.assertEqual(response.status_code, 409)

    def test_saves_and_lists_country_codes_for_new_manual_cb(self):
        self.payload.update(origin_country="mx", destination_country="us")
        response = ManualShipmentView.as_view()(self.request("post", self.payload))
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["origin_country"], "MX")
        self.assertEqual(response.data["destination_country"], "US")
        response = ManualShipmentView.as_view()(self.request("get"))
        self.assertEqual(response.data["shipments"][0]["origin_country"], "MX")
        self.assertEqual(response.data["shipments"][0]["destination_country"], "US")

    def test_missing_countries_remain_unknown_and_invalid_country_is_rejected(self):
        response = ManualShipmentView.as_view()(self.request("post", self.payload))
        self.assertEqual(response.data["origin_country"], "")
        self.assertEqual(response.data["destination_country"], "")
        self.payload.update(cb_number="S987654321", origin_country="Mexico")
        response = ManualShipmentView.as_view()(self.request("post", self.payload))
        self.assertEqual(response.status_code, 400)

    def test_special_quote_normalization_matches_frontend(self):
        self.payload["freight"] = "On board courier   (OBC) - International"
        response = ManualShipmentView.as_view()(self.request("post", self.payload))
        self.assertEqual(response.status_code, 201)

    def test_proof_upload_download_and_company_isolation(self):
        item = CargobaseManualShipment.objects.create(
            company=self.company, created_by=self.user, **self.payload
        )
        content = b"%PDF-1.4 test"
        payload = {"name": "proof.pdf", "content": base64.b64encode(content).decode()}
        response = ManualShipmentProofView.as_view()(
            self.request("put", payload), shipment_id=item.id
        )
        self.assertEqual(response.status_code, 200)
        response = ManualShipmentProofView.as_view()(self.request("get"), shipment_id=item.id)
        self.assertEqual(response.content, content)
        self.assertEqual(response["Content-Type"], "application/pdf")
        self.assertEqual(response["Cache-Control"], "no-store")
        invalid = {"name": "bad.pdf", "content": base64.b64encode(b"not pdf").decode()}
        response = ManualShipmentProofView.as_view()(
            self.request("put", invalid), shipment_id=item.id
        )
        self.assertEqual(response.status_code, 400)
        item.refresh_from_db()
        self.assertEqual(bytes(item.proof_content), content)
        invalid["content"] = base64.b64encode(b"%PDF-" + b"x" * (5 * 1024 * 1024)).decode()
        response = ManualShipmentProofView.as_view()(
            self.request("put", invalid), shipment_id=item.id
        )
        self.assertEqual(response.status_code, 400)
        other_item = CargobaseManualShipment.objects.create(
            company=self.other, created_by=self.user, **self.payload
        )
        response = ManualShipmentProofView.as_view()(
            self.request("get"), shipment_id=other_item.id
        )
        self.assertEqual(response.status_code, 404)

    def test_accounts_encrypted_and_visible_only_to_company(self):
        with override_settings(FEDEX_ACCOUNT_ENCRYPTION_KEY=Fernet.generate_key().decode()):
            response = FedexSavedPayersView.as_view()(self.request(
                "post", {"label": "Partner", "account_number": "123456789"}
            ))
            self.assertEqual(response.status_code, 201)
            self.assertNotIn("account_number", response.data)
            payer = FedexSavedPayer.objects.get()
            self.assertNotIn(b"123456789", bytes(payer.encrypted_account))
            self.assertEqual(decrypt_payer(payer), "123456789")
            FedexSavedPayer.objects.create(
                company=self.other, label="Other", encrypted_account=payer.encrypted_account,
                last_four="6789",
            )
            response = FedexSavedPayersView.as_view()(self.request("get"))
            self.assertEqual(len(response.data["accounts"]), 1)
            self.assertEqual(response.data["accounts"][0]["last_four"], "6789")
            self.assertNotIn("account_number", response.data["accounts"][0])
            another = User.objects.create_user(email="operator2@example.test", password="test")
            Membership.objects.create(user=another, company=self.company, role=Role.OPERATOR)
            request = self.factory.get("/", **self.headers)
            force_authenticate(request, user=another)
            response = FedexSavedPayersView.as_view()(request)
            self.assertEqual(response.data["accounts"][0]["id"], payer.id)

    @override_settings(FEDEX_ACCOUNT_ENCRYPTION_KEY="")
    def test_account_saving_requires_encryption_key(self):
        response = FedexSavedPayersView.as_view()(self.request(
            "post", {"label": "Partner", "account_number": "123456789"}
        ))
        self.assertEqual(response.status_code, 503)
        self.assertFalse(FedexSavedPayer.objects.exists())
