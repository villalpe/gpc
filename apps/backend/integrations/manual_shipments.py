import base64
import binascii
import re
import unicodedata

from django.db import IntegrityError, transaction
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import Role
from accounts.permissions import CanAccessQuotes, user_role_for_company
from companies.models import Company
from core.company_context import get_active_company_id

from .models import CargobaseManualShipment, FedexShipment


class ManualShipmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = CargobaseManualShipment
        fields = (
            "id", "cb_number", "quote_reference", "freight", "quote_title", "created_at",
            "proof_name", "proof_uploaded_at", "origin_country", "destination_country",
        )
        read_only_fields = ("id", "created_at", "proof_name", "proof_uploaded_at")

    def validate_cb_number(self, value):
        if not re.fullmatch(r"S\d{9}", value):
            raise serializers.ValidationError("El número CB no es válido.")
        return value

    def validate_origin_country(self, value):
        return self._validate_country(value)

    def validate_destination_country(self, value):
        return self._validate_country(value)

    @staticmethod
    def _validate_country(value):
        value = value.strip().upper()
        if value and not re.fullmatch(r"[A-Z]{2}", value):
            raise serializers.ValidationError("Indica un código de país de dos letras.")
        return value

    def validate(self, attrs):
        def normalize(value):
            return " ".join(unicodedata.normalize("NFKC", value).split()).casefold()

        if not (
            "on board courier (obc)" in normalize(attrs.get("freight", ""))
            or "hand carry & ground expedite" in normalize(attrs.get("quote_title", ""))
        ):
            raise serializers.ValidationError("La quote no corresponde a OBC o Hand Carry.")
        return attrs


class ManualShipmentView(APIView):
    permission_classes = [IsAuthenticated, CanAccessQuotes]

    def company_id(self, request):
        company_id = get_active_company_id(request)
        if user_role_for_company(request.user, company_id) not in {
            Role.SUPERADMIN, Role.ADMIN_COMPANY, Role.OPERATOR,
        } or not Company.objects.filter(pk=company_id, is_active=True).exists():
            raise PermissionDenied("No tienes permiso para gestionar estos envíos.")
        return company_id

    def get(self, request):
        items = CargobaseManualShipment.objects.filter(
            company_id=self.company_id(request)
        ).defer("proof_content")
        return Response({"shipments": ManualShipmentSerializer(items, many=True).data})

    def post(self, request):
        company_id = self.company_id(request)
        serializer = ManualShipmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        with transaction.atomic():
            Company.objects.select_for_update().get(pk=company_id)
            if FedexShipment.objects.filter(
                company_id=company_id, cb_number=data["cb_number"],
                status__in=["processing", "created", "uncertain"],
            ).exists():
                return Response(
                    {"detail": "Este CB ya tiene una solicitud FedEx activa."},
                    status=status.HTTP_409_CONFLICT,
                )
            try:
                with transaction.atomic():
                    item = CargobaseManualShipment.objects.create(
                        company_id=company_id, created_by=request.user, **data
                    )
            except IntegrityError:
                return Response(
                    {"detail": "Este CB ya está guardado como envío especial."},
                    status=status.HTTP_409_CONFLICT,
                )
        return Response(ManualShipmentSerializer(item).data, status=status.HTTP_201_CREATED)


class ManualShipmentProofView(ManualShipmentView):
    def item(self, request, shipment_id):
        from django.shortcuts import get_object_or_404
        return get_object_or_404(
            CargobaseManualShipment, id=shipment_id, company_id=self.company_id(request)
        )

    def get(self, request, shipment_id):
        item = self.item(request, shipment_id)
        if item.proof_content is None:
            return Response({"detail": "No hay prueba de entrega."}, status=404)
        response = HttpResponse(bytes(item.proof_content), content_type=item.proof_type)
        extension = {
            "application/pdf": "pdf",
            "image/png": "png",
            "image/jpeg": "jpg",
        }[item.proof_type]
        response["Content-Disposition"] = f'attachment; filename="prueba-entrega.{extension}"'
        response["X-Content-Type-Options"] = "nosniff"
        response["Cache-Control"] = "no-store"
        return response

    def put(self, request, shipment_id):
        item = self.item(request, shipment_id)
        name, encoded = request.data.get("name"), request.data.get("content")
        if not isinstance(name, str) or not name.strip() or len(name) > 255:
            return Response({"detail": "Nombre de archivo inválido."}, status=400)
        if not isinstance(encoded, str) or len(encoded) > 7_000_000:
            return Response({"detail": "Archivo inválido o mayor de 5 MB."}, status=400)
        try:
            content = base64.b64decode(encoded, validate=True)
        except (ValueError, binascii.Error):
            return Response({"detail": "No se pudo leer el archivo."}, status=400)
        if content.startswith(b"%PDF-"):
            content_type = "application/pdf"
        elif content.startswith(b"\x89PNG\r\n\x1a\n"):
            content_type = "image/png"
        elif content.startswith(b"\xff\xd8\xff"):
            content_type = "image/jpeg"
        else:
            return Response({"detail": "Solo se admiten archivos PDF, PNG o JPEG."}, status=400)
        if len(content) > 5 * 1024 * 1024:
            return Response({"detail": "El archivo supera 5 MB."}, status=400)
        item.proof_name = name.strip()
        item.proof_content = content
        item.proof_type = content_type
        item.proof_uploaded_at = timezone.now()
        item.proof_uploaded_by = request.user
        item.save(update_fields=[
            "proof_name", "proof_content", "proof_type", "proof_uploaded_at", "proof_uploaded_by",
        ])
        return Response(ManualShipmentSerializer(item).data)
