from django.urls import path, re_path

from .dhl import DhlNotificationPreferencesView, DhlRatesView
from .fedex_payers import FedexSavedPayersView
from .gmail import GmailConnectionView, GmailOAuthCallbackView, GmailOAuthStartView, GmailSearchView
from .gmail_reply import GmailReplyPreviewView, GmailReplySendView
from .manual_shipments import ManualShipmentProofView, ManualShipmentView
from .views import (
    FedexCommodityTemplatesView,
    FedexCreateShipmentView,
    FedexCreationNotificationRetryView,
    FedexEmailShipmentView,
    FedexNotificationPreferencesView,
    FedexRatesView,
    FedexSavedAddressesView,
    FedexShipmentLabelView,
    FedexShipmentResolveView,
    FedexShipmentTemplatesView,
    FedexShipmentTrackView,
    FedexTrackView,
    SkydropxShipmentsView,
)

urlpatterns = [
    path("dhl/rates/", DhlRatesView.as_view(), name="dhl-rates"),
    re_path(
        r"^dhl/preferences/(?P<cb_number>S\d{9})/$",
        DhlNotificationPreferencesView.as_view(),
        name="dhl-preferences",
    ),
    path("gmail/connection/", GmailConnectionView.as_view(), name="gmail-connection"),
    path("gmail/oauth/start/", GmailOAuthStartView.as_view(), name="gmail-oauth-start"),
    path("gmail/oauth/callback/", GmailOAuthCallbackView.as_view(), name="gmail-oauth-callback"),
    path("gmail/search/", GmailSearchView.as_view(), name="gmail-search"),
    path("gmail/reply/preview/", GmailReplyPreviewView.as_view(), name="gmail-reply-preview"),
    path("gmail/reply/", GmailReplySendView.as_view(), name="gmail-reply"),
    path("cargobase/manual-shipments/", ManualShipmentView.as_view(), name="manual-shipments"),
    path(
        "cargobase/manual-shipments/<int:shipment_id>/proof/",
        ManualShipmentProofView.as_view(), name="manual-shipment-proof",
    ),
    path("fedex/track/", FedexTrackView.as_view(), name="fedex-track"),
    path("fedex/rates/", FedexRatesView.as_view(), name="fedex-rates"),
    path("fedex/addresses/", FedexSavedAddressesView.as_view(), name="fedex-addresses"),
    path(
        "fedex/shipment-templates/", FedexShipmentTemplatesView.as_view(),
        name="fedex-shipment-templates",
    ),
    path(
        "fedex/commodity-templates/", FedexCommodityTemplatesView.as_view(),
        name="fedex-commodity-templates",
    ),
    path("fedex/payers/", FedexSavedPayersView.as_view(), name="fedex-payers"),
    re_path(
        r"^fedex/preferences/(?P<cb_number>S\d{9})/$",
        FedexNotificationPreferencesView.as_view(),
        name="fedex-preferences",
    ),
    path("fedex/shipments/", FedexCreateShipmentView.as_view(), name="fedex-create-shipment"),
    path("fedex/shipments/email/", FedexEmailShipmentView.as_view(), name="fedex-email-shipment"),
    path(
        "fedex/shipments/<int:shipment_id>/retry-notification/",
        FedexCreationNotificationRetryView.as_view(),
        name="fedex-retry-notification",
    ),
    path(
        "fedex/shipments/labels/<int:label_id>/",
        FedexShipmentLabelView.as_view(),
        name="fedex-shipment-label",
    ),
    path(
        "fedex/shipments/<int:shipment_id>/resolve/",
        FedexShipmentResolveView.as_view(),
        name="fedex-shipment-resolve",
    ),
    path(
        "fedex/shipments/<int:shipment_id>/track/",
        FedexShipmentTrackView.as_view(),
        name="fedex-shipment-track",
    ),
    path("skydropx/shipments/", SkydropxShipmentsView.as_view(), name="skydropx-shipments"),
]