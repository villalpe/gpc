import json
import logging

import requests
from django.conf import settings

logger = logging.getLogger(__name__)


class FedexClient:
    DOCUMENTS_SANDBOX_URL = "https://documentapitest.prod.fedex.com/sandbox"

    def __init__(self):
        self.base_url = settings.FEDEX_BASE_URL.rstrip("/")
        self.api_key = settings.FEDEX_API_KEY
        self.secret_key = settings.FEDEX_SECRET_KEY
        self.timeout = getattr(settings, "FEDEX_TIMEOUT_SECONDS", 20)
        self._token = None

    def _get_token(self) -> str:
        if self._token:
            return self._token

        url = f"{self.base_url}/oauth/token"
        payload = {
            "grant_type": "client_credentials",
            "client_id": self.api_key,
            "client_secret": self.secret_key,
        }
        headers = {"Content-Type": "application/x-www-form-urlencoded"}

        resp = requests.post(url, data=payload, headers=headers, timeout=self.timeout)
        resp.raise_for_status()
        data = resp.json()
        self._token = data["access_token"]
        return self._token

    def _headers(self):
        return {
            "Authorization": f"Bearer {self._get_token()}",
            "Content-Type": "application/json",
        }

    def track(self, tracking_number: str) -> dict:
        url = f"{self.base_url}/track/v1/trackingnumbers"
        payload = {
            "includeDetailedScans": True,
            "trackingInfo": [{"trackingNumberInfo": {"trackingNumber": tracking_number}}],
        }
        resp = requests.post(url, json=payload, headers=self._headers(), timeout=self.timeout)
        resp.raise_for_status()
        return resp.json()

    def rates(self, payload: dict) -> dict:
        resp = requests.post(
            f"{self.base_url}/rate/v1/rates/quotes",
            json=payload,
            headers=self._headers(),
            timeout=self.timeout,
        )
        resp.raise_for_status()
        return resp.json()

    def create_shipment(self, payload: dict) -> dict:
        url = f"{self.base_url}/ship/v1/shipments"
        resp = requests.post(
            url,
            json=payload,
            headers=self._headers(),
            timeout=self.timeout,
        )
        resp.raise_for_status()
        return resp.json()

    def upload_commercial_invoice(self, content: bytes, origin: str, destination: str) -> str:
        if self.base_url != "https://apis-sandbox.fedex.com":
            raise ValueError("La carga de documentos FedEx solo está habilitada en sandbox.")
        metadata = {
            "workflowName": "ETDPreshipment",
            "carrierCode": "FDXE",
            "name": "commercial-invoice.pdf",
            "contentType": "application/pdf",
            "meta": {
                "shipDocumentType": "COMMERCIAL_INVOICE",
                "originCountryCode": origin,
                "destinationCountryCode": destination,
            },
        }
        try:
            token = self._get_token()
        except requests.RequestException:
            logger.warning("FedEx invoice: token request failed.")
            raise
        try:
            response = requests.post(
                f"{self.DOCUMENTS_SANDBOX_URL}/documents/v1/etds/upload",
                headers={"Authorization": f"Bearer {token}"},
                files=[
                    ("document", (None, json.dumps(metadata), "application/json")),
                    ("attachment", ("commercial-invoice.pdf", content, "application/pdf")),
                ],
                timeout=self.timeout,
            )
            response.raise_for_status()
        except requests.RequestException:
            logger.warning("FedEx invoice: document upload request failed.")
            raise
        doc_id = response.json().get("output", {}).get("meta", {}).get("docId")
        if not isinstance(doc_id, str) or not doc_id.strip() or len(doc_id) > 200:
            raise ValueError("FedEx no confirmó la carga de la factura.")
        return doc_id