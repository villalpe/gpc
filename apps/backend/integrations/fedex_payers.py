import logging

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from rest_framework import serializers, status
from rest_framework.response import Response

from .manual_shipments import ManualShipmentView
from .models import FedexSavedPayer

logger = logging.getLogger(__name__)


def payer_cipher():
    try:
        return Fernet(settings.FEDEX_ACCOUNT_ENCRYPTION_KEY.encode("ascii"))
    except (ValueError, UnicodeEncodeError):
        raise ValueError("Configura una clave válida para guardar cuentas FedEx.")


def decrypt_payer(payer):
    try:
        return payer_cipher().decrypt(bytes(payer.encrypted_account)).decode("utf-8")
    except (InvalidToken, UnicodeDecodeError):
        logger.error("No se pudo descifrar la cuenta FedEx guardada %s.", payer.pk)
        raise ValueError("No se pudo leer la cuenta FedEx guardada.")


class SavedPayerSerializer(serializers.ModelSerializer):
    account_number = serializers.CharField(
        min_length=5, max_length=30, write_only=True, trim_whitespace=True
    )

    class Meta:
        model = FedexSavedPayer
        fields = ("id", "label", "account_number", "last_four")
        read_only_fields = ("id", "last_four")


class FedexSavedPayersView(ManualShipmentView):
    def get(self, request):
        payers = FedexSavedPayer.objects.filter(company_id=self.company_id(request))
        return Response({"accounts": SavedPayerSerializer(payers, many=True).data})

    def post(self, request):
        company_id = self.company_id(request)
        serializer = SavedPayerSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        number = serializer.validated_data["account_number"]
        try:
            encrypted = payer_cipher().encrypt(number.encode("utf-8"))
        except ValueError as error:
            return Response({"detail": str(error)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        payer = FedexSavedPayer.objects.create(
            company_id=company_id, created_by=request.user,
            label=serializer.validated_data["label"],
            encrypted_account=encrypted, last_four=number[-4:],
        )
        return Response(SavedPayerSerializer(payer).data, status=status.HTTP_201_CREATED)
