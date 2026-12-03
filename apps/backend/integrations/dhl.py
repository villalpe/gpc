import logging
from datetime import datetime
from decimal import Decimal

import requests
from django.conf import settings
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permission_service import can_view_price
from accounts.permissions import CanAccessQuotes
from core.company_context import get_active_company_id

from .models import DhlNotificationPreferences
from .serializers import FedexNotificationPreferencesSerializer

logger = logging.getLogger(__name__)
TEST_RATES_URL = "https://express.api.dhl.com/mydhlapi/test/rates"


class RateAddressSerializer(serializers.Serializer):
    country_code = serializers.RegexField(r"^[A-Za-z]{2}$")
    postal_code = serializers.CharField(max_length=20)
    city = serializers.CharField(max_length=100)


class RatePackageSerializer(serializers.Serializer):
    quantity = serializers.IntegerField(min_value=1, max_value=40)
    weight = serializers.DecimalField(max_digits=10, decimal_places=3, min_value=Decimal("0.001"))
    weight_units = serializers.ChoiceField(choices=("KG", "LB"))
    length = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.01"))
    width = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.01"))
    height = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.01"))
    dimension_units = serializers.ChoiceField(choices=("CM", "IN"))


class RateRequestSerializer(serializers.Serializer):
    planned_date_time = serializers.RegexField(
        r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00 GMT[+-]\d{2}:\d{2}$"
    )
    sender = RateAddressSerializer()
    recipient = RateAddressSerializer()
    packages = RatePackageSerializer(many=True, allow_empty=False, max_length=40)
    is_customs_declarable = serializers.BooleanField()
    declared_value = serializers.DecimalField(
        max_digits=12, decimal_places=2, min_value=Decimal("0"), required=False
    )
    declared_currency = serializers.RegexField(r"^[A-Za-z]{3}$", required=False)

    def validate_planned_date_time(self, value):
        try:
            datetime.strptime(value, "%Y-%m-%dT%H:%M:%S GMT%z")
        except ValueError:
            raise serializers.ValidationError(
                "Indica fecha, hora y zona horaria válidas."
            ) from None
        return value

    def validate(self, attrs):
        origin = attrs["sender"]["country_code"].upper()
        destination = attrs["recipient"]["country_code"].upper()
        if origin == destination or "MX" not in (origin, destination):
            raise serializers.ValidationError(
                {"detail": "DHL está habilitado para rutas internacionales desde o hacia México."}
            )
        if sum(item["quantity"] for item in attrs["packages"]) > 40:
            raise serializers.ValidationError({"packages": "Máximo 40 paquetes por consulta."})
        if attrs["is_customs_declarable"] and (
            "declared_value" not in attrs or "declared_currency" not in attrs
        ):
            raise serializers.ValidationError(
                {"detail": "Indica el valor declarado y la moneda para mercancías."}
            )
        return attrs


def rate_payload(data, account):
    def address(party):
        return {
            "countryCode": party["country_code"].upper(),
            "postalCode": party["postal_code"],
            "cityName": party["city"],
        }

    packages = []
    for package in data["packages"]:
        factor = Decimal("2.54") if package["dimension_units"] == "IN" else Decimal("1")
        weight_factor = Decimal("0.45359237") if package["weight_units"] == "LB" else Decimal("1")
        item = {
            "weight": float(package["weight"] * weight_factor),
            "dimensions": {
                key: float(package[key] * factor) for key in ("length", "width", "height")
            },
        }
        packages.extend([item] * package["quantity"])
    result = {
        "customerDetails": {
            "shipperDetails": address(data["sender"]),
            "receiverDetails": address(data["recipient"]),
        },
        "accounts": [{"typeCode": "shipper", "number": account}],
        "plannedShippingDateAndTime": data["planned_date_time"],
        "unitOfMeasurement": "metric",
        "isCustomsDeclarable": data["is_customs_declarable"],
        "packages": packages,
    }
    if data["is_customs_declarable"]:
        result["monetaryAmount"] = [{
            "typeCode": "declaredValue",
            "value": float(data["declared_value"]),
            "currency": data["declared_currency"].upper(),
        }]
    return result


def normalize_products(products):
    results = []
    for product in products:
        if not isinstance(product, dict):
            raise ValueError("Invalid product")
        code = product.get("productCode")
        if not isinstance(code, str) or not code:
            raise ValueError("Missing product code")
        prices = product.get("totalPrice", [])
        if not isinstance(prices, list):
            raise ValueError("Invalid prices")
        normalized_prices = []
        for price in prices:
            if not isinstance(price, dict) or not isinstance(price.get("price"), (int, float)):
                raise ValueError("Invalid price")
            for key in ("priceCurrency", "currencyType"):
                if key in price and not isinstance(price[key], str):
                    raise ValueError("Invalid currency")
            normalized_prices.append({
                "price": price["price"],
                "priceCurrency": price.get("priceCurrency", ""),
                "currencyType": price.get("currencyType", ""),
            })
        delivery = product.get("deliveryCapabilities") or {}
        if not isinstance(delivery, dict):
            raise ValueError("Invalid delivery details")
        name = product.get("productName", "")
        date = delivery.get("estimatedDeliveryDateAndTime")
        days = delivery.get("totalTransitDays")
        if not isinstance(name, str) or (date is not None and not isinstance(date, str)):
            raise ValueError("Invalid product details")
        if days is not None and (isinstance(days, bool) or not isinstance(days, (int, float, str))):
            raise ValueError("Invalid transit days")
        results.append({
            "productCode": code,
            "productName": name,
            "totalPrice": normalized_prices,
            "deliveryCapabilities": {
                "estimatedDeliveryDateAndTime": date,
                "totalTransitDays": days,
            },
        })
    return results


class DhlRatesView(APIView):
    permission_classes = [IsAuthenticated, CanAccessQuotes]

    def post(self, request):
        company_id = get_active_company_id(request)
        if not can_view_price(request.user, company_id):
            return Response({"detail": "No tienes permiso para consultar tarifas."}, status=403)
        serializer = RateRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not all((
            settings.DHL_EXPRESS_TEST_API_KEY,
            settings.DHL_EXPRESS_TEST_SECRET_KEY,
            settings.DHL_EXPRESS_TEST_ACCOUNT_NUMBER,
        )):
            return Response(
                {"detail": "Faltan las credenciales o la cuenta de prueba MyDHL en el backend."},
                status=503,
            )
        try:
            response = requests.post(
                TEST_RATES_URL,
                json=rate_payload(
                    serializer.validated_data, settings.DHL_EXPRESS_TEST_ACCOUNT_NUMBER
                ),
                auth=(settings.DHL_EXPRESS_TEST_API_KEY, settings.DHL_EXPRESS_TEST_SECRET_KEY),
                timeout=settings.DHL_EXPRESS_TIMEOUT_SECONDS,
                allow_redirects=False,
            )
            response.raise_for_status()
            if response.status_code != 200:
                logger.warning(
                    "MyDHL test rates returned unexpected status %s.", response.status_code
                )
                return Response({"detail": "MyDHL devolvió una respuesta inesperada."}, status=502)
            data = response.json()
            products = data.get("products") if isinstance(data, dict) else None
            if not isinstance(products, list):
                raise ValueError("Missing products")
            products = normalize_products(products)
        except requests.Timeout:
            return Response({"detail": "MyDHL excedió el tiempo de espera."}, status=504)
        except requests.RequestException as error:
            code = error.response.status_code if error.response is not None else None
            logger.warning("MyDHL test rates failed (HTTP %s).", code)
            return Response(
                {
                    "detail": "MyDHL rechazó o no pudo completar la consulta.",
                    "upstream_status": code,
                },
                status=502,
            )
        except ValueError:
            logger.warning("MyDHL test rates returned invalid JSON.")
            return Response({"detail": "MyDHL devolvió una respuesta inválida."}, status=502)
        return Response({"products": products})


class DhlNotificationPreferencesView(APIView):
    permission_classes = [IsAuthenticated, CanAccessQuotes]

    def get(self, request, cb_number):
        company_id = get_active_company_id(request)
        if not can_view_price(request.user, company_id):
            return Response(
                {"detail": "No tienes permiso para gestionar preferencias."}, status=403
            )
        obj = DhlNotificationPreferences.objects.filter(
            company_id=company_id, cb_number=cb_number
        ).first()
        return Response({"preferences": obj.preferences if obj else None})

    def put(self, request, cb_number):
        company_id = get_active_company_id(request)
        if not can_view_price(request.user, company_id):
            return Response(
                {"detail": "No tienes permiso para gestionar preferencias."}, status=403
            )
        serializer = FedexNotificationPreferencesSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        obj, _ = DhlNotificationPreferences.objects.update_or_create(
            company_id=company_id,
            cb_number=cb_number,
            defaults={"preferences": serializer.validated_data},
        )
        return Response({"preferences": obj.preferences})
