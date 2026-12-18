from django.conf import settings
from django.db import models


class CargobaseManualShipment(models.Model):
    company = models.ForeignKey("companies.Company", on_delete=models.CASCADE)
    cb_number = models.CharField(max_length=10)
    quote_reference = models.CharField(max_length=120)
    freight = models.CharField(max_length=120, blank=True)
    quote_title = models.CharField(max_length=255, blank=True)
    origin_country = models.CharField(max_length=2, blank=True, default="")
    destination_country = models.CharField(max_length=2, blank=True, default="")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    proof_name = models.CharField(max_length=255, blank=True)
    proof_type = models.CharField(max_length=30, blank=True)
    proof_content = models.BinaryField(null=True)
    proof_uploaded_at = models.DateTimeField(null=True)
    proof_uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True,
        related_name="cargobase_proofs_uploaded",
    )

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["company", "cb_number"], name="manual_company_cb")
        ]


class FedexSavedAddress(models.Model):
    company = models.ForeignKey("companies.Company", on_delete=models.CASCADE)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True
    )
    label = models.CharField(max_length=120)
    party = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["company", "created_at"])]


class FedexCommodityTemplate(models.Model):
    company = models.ForeignKey("companies.Company", on_delete=models.CASCADE)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True)
    name = models.CharField(max_length=120)
    commodity = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]


class FedexSavedPayer(models.Model):
    company = models.ForeignKey("companies.Company", on_delete=models.CASCADE)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True)
    label = models.CharField(max_length=120)
    encrypted_account = models.BinaryField()
    last_four = models.CharField(max_length=4)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]


class GmailConnection(models.Model):
    company = models.ForeignKey("companies.Company", on_delete=models.CASCADE)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    email_address = models.EmailField()
    encrypted_refresh_token = models.BinaryField()
    scopes = models.CharField(max_length=500, blank=True, default="")
    connected_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["company", "user"], name="gmail_connection_company_user"
            )
        ]


class GmailReply(models.Model):
    class Status(models.TextChoices):
        SENDING = "sending", "Enviando"
        SENT = "sent", "Enviado"
        UNCERTAIN = "uncertain", "Resultado por verificar"
        FAILED = "failed", "Rechazado"

    company = models.ForeignKey("companies.Company", on_delete=models.CASCADE)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True,
        related_name="gmail_replies",
    )
    shipment = models.ForeignKey(
        "FedexShipment", on_delete=models.CASCADE, related_name="gmail_replies"
    )
    cb_number = models.CharField(max_length=10)
    sender_email = models.EmailField()
    thread_id = models.CharField(max_length=64)
    source_message_id = models.CharField(max_length=64)
    to_addresses = models.JSONField(default=list)
    cc_addresses = models.JSONField(default=list)
    status = models.CharField(max_length=20, choices=Status.choices)
    gmail_message_id = models.CharField(max_length=64, blank=True, default="")
    error_detail = models.CharField(max_length=250, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["shipment"],
                condition=models.Q(status__in=["sending", "sent", "uncertain"]),
                name="gmail_reply_active_shipment",
            )
        ]


class GmailOAuthAttempt(models.Model):
    company = models.ForeignKey("companies.Company", on_delete=models.CASCADE)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    state_hash = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class FedexNotificationPreferences(models.Model):
    company = models.ForeignKey("companies.Company", on_delete=models.CASCADE)
    cb_number = models.CharField(max_length=10)
    preferences = models.JSONField()
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["company", "cb_number"], name="fedex_pref_company_cb")
        ]


class DhlNotificationPreferences(models.Model):
    company = models.ForeignKey("companies.Company", on_delete=models.CASCADE)
    cb_number = models.CharField(max_length=10)
    preferences = models.JSONField()
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["company", "cb_number"], name="dhl_pref_company_cb")
        ]


class FedexShipment(models.Model):
    class Status(models.TextChoices):
        PROCESSING = "processing", "En proceso"
        CREATED = "created", "Guía creada"
        UNCERTAIN = "uncertain", "Resultado por verificar"
        FAILED = "failed", "FedEx rechazó la solicitud"

    class NotificationStatus(models.TextChoices):
        NOT_REQUESTED = "not_requested", "No solicitado"
        PENDING = "pending", "Pendiente"
        SENDING = "sending", "Enviando"
        SENT = "sent", "Aceptado por el servidor de correo"
        FAILED = "failed", "No confirmado"

    company = models.ForeignKey(
        "companies.Company", on_delete=models.CASCADE, related_name="fedex_shipments"
    )
    cb_number = models.CharField(max_length=10)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="fedex_shipments_created",
    )
    status = models.CharField(max_length=20, choices=Status.choices)
    ship_date = models.DateField()
    service_type = models.CharField(max_length=60)
    pickup_type = models.CharField(max_length=40)
    tracking_number = models.CharField(max_length=40, blank=True, default="")
    tracking_numbers = models.JSONField(default=list)
    shipment_data = models.JSONField()
    notification_status = models.CharField(
        max_length=20, choices=NotificationStatus.choices,
        default=NotificationStatus.NOT_REQUESTED,
    )
    notification_groups = models.JSONField(default=list)
    notification_attempted_at = models.DateTimeField(null=True, blank=True)
    notification_error = models.CharField(max_length=250, blank=True, default="")
    error_detail = models.CharField(max_length=500, blank=True, default="")
    warning = models.CharField(max_length=500, blank=True, default="")
    fedex_transaction_id = models.CharField(max_length=100, blank=True, default="")
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="fedex_shipments_resolved",
    )
    resolution_note = models.CharField(max_length=500, blank=True, default="")
    resolved_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["company", "cb_number"],
                condition=models.Q(status__in=["processing", "created", "uncertain"]),
                name="fedex_shipment_active_company_cb",
            )
        ]
        indexes = [
            models.Index(fields=["company", "status", "created_at"]),
            models.Index(fields=["company", "tracking_number"]),
        ]


class FedexShipmentLabel(models.Model):
    shipment = models.ForeignKey(
        FedexShipment, on_delete=models.CASCADE, related_name="labels"
    )
    file_name = models.CharField(max_length=120)
    content = models.BinaryField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]