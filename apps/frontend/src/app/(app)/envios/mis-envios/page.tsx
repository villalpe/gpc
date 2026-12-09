"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import FedexCreationNotification, { type NotificationStatus } from "@/components/tracking/FedexCreationNotification";
import FedexLabelEmail from "@/components/tracking/FedexLabelEmail";
import ManualShipmentHistory, { type ManualShipment } from "@/components/tracking/ManualShipmentHistory";
import GmailConversationSearch from "@/components/tracking/GmailConversationSearch";
import { routeKind, type RouteKind } from "@/lib/shipments/route-kind";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  PackageSearch,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

type ShipmentAddress = {
  country_code?: string;
  city?: string;
  state?: string;
  postal_code?: string;
  area?: string;
  street?: string;
  exterior_number?: string;
  contact_name?: string;
  contact_phone?: string;
  company_name?: string;
};

type ShipmentParcel = {
  length_cm: number;
  width_cm: number;
  height_cm: number;
  weight_kg: string | number;
  declared_value: string | number;
  package_protected: boolean;
  contents_description: string;
  consignment_note: string;
  packaging_type: string;
};

type Shipment = {
  id: number;
  provider: string;
  status: "pending" | "booked" | "canceled" | string;
  carrier: string;
  service: string;
  estimated_days: number | null;
  origin: ShipmentAddress;
  destination: ShipmentAddress;
  weight_summary: { chargeable_kg?: number; real_kg?: number; volumetric_kg?: number };
  parcels: ShipmentParcel[];
  rate: { price?: string | number };
  price?: string | number | null;
  total_price?: string | number | null;
  notes: string;
  created_at: string;
  label_url?: string | null;
};

type FedexHistoryShipment = {
  id: number;
  cb_number: string;
  status: "processing" | "created" | "uncertain" | "failed";
  status_label: string;
  ship_date: string;
  created_at: string;
  service_type: string;
  tracking_number: string;
  tracking_numbers: string[];
  package_count: number;
  origin: { city: string; state: string; country_code?: string };
  destination: { city: string; state: string; country_code?: string };
  labels: { id: number; file_name: string }[];
  gmail_reply_status: "sending" | "sent" | "uncertain" | "failed" | "";
  warning: string;
  notification_status: NotificationStatus;
  notification_error: string;
  tracking: {
    status: "pending" | "received" | "in_transit" | "delivered" | "delayed" | "unknown";
    description: string;
    location: string;
    updated_at: string | null;
  };
  error_detail: string;
  resolution_note: string;
  resolved_by_email: string;
  resolved_at: string | null;
};

const STATUS_LABEL: Record<string, { text: string; cls: string }> = {
  pending: {
    text: "Pendiente",
    cls: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200",
  },
  booked: {
    text: "Guía generada",
    cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200",
  },
  canceled: {
    text: "Cancelado",
    cls: "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-200",
  },
};

const TRACKING_STATUS_LABEL: Record<string, { text: string; cls: string }> = {
  pending: {
    text: "Pendiente de entrega a FedEx",
    cls: "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-white/80",
  },
  received: {
    text: "Recibido por FedEx",
    cls: "bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-200",
  },
  in_transit: {
    text: "En tránsito",
    cls: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-200",
  },
  delivered: {
    text: "Entregado",
    cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200",
  },
  delayed: {
    text: "Retrasado / excepción",
    cls: "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-200",
  },
  unknown: {
    text: "Estado desconocido",
    cls: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200",
  },
};

function place(a: ShipmentAddress) {
  return [a.city, a.state, a.country_code].filter(Boolean).join(", ") || "-";
}

function formatDate(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "-"
    : d.toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });
}

function formatMXN(value: string | number) {
  const n = Number(value);
  return Number.isNaN(n)
    ? "-"
    : new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(n);
}

function formatPrice(s: Shipment) {
  const raw = s.rate?.price ?? s.price ?? s.total_price;
  if (raw === undefined || raw === null || raw === "") return "-";
  const n = Number(raw);
  return Number.isNaN(n) ? "-" : `$${n.toFixed(2)} MXN`;
}

function insuredTotal(s: Shipment) {
  return s.parcels
    .filter((p) => p.package_protected)
    .reduce((acc, p) => acc + (Number(p.declared_value) || 0), 0);
}

function CopyableTrackingNumber({ trackingNumber }: { trackingNumber: string }) {
  const [message, setMessage] = useState("");

  async function copyTrackingNumber() {
    setMessage("");
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Portapapeles no disponible.");
      }
      await navigator.clipboard.writeText(trackingNumber);
      setMessage("Guía copiada.");
    } catch {
      setMessage("No se pudo copiar. Selecciona el número y cópialo manualmente.");
    }
  }

  return (
    <div className="group">
      <div className="flex items-start gap-1">
        <span className="min-w-0 break-words [overflow-wrap:anywhere] font-mono font-bold text-[#9F2436] dark:text-rose-300">
          {trackingNumber}
        </span>
        <button
          type="button"
          onClick={() => void copyTrackingNumber()}
          aria-label={`Copiar guía ${trackingNumber}`}
          title="Copiar guía"
          className="shrink-0 rounded p-1 text-slate-600 opacity-0 transition-opacity hover:text-[#C1374A] group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#C1374A] dark:text-white/70 [@media(hover:none)]:opacity-100"
        >
          <Copy className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <p role="status" aria-live="polite" className="mt-1 text-xs text-slate-600 dark:text-white/70">
        {message}
      </p>
    </div>
  );
}

export default function MisEnviosPage() {
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const [fedexShipments, setFedexShipments] = useState<FedexHistoryShipment[]>([]);
  const [fedexLoading, setFedexLoading] = useState(true);
  const [fedexError, setFedexError] = useState("");
  const [canResolveFedex, setCanResolveFedex] = useState(false);
  const [canNotifyFedex, setCanNotifyFedex] = useState(false);
  const [gmailShipmentId, setGmailShipmentId] = useState<number | null>(null);
  const [routeFilter, setRouteFilter] = useState<RouteKind>("national");
  const [carrierFilter, setCarrierFilter] = useState("");
  const [trackingStatusFilter, setTrackingStatusFilter] = useState("");
  const [trackingBusyId, setTrackingBusyId] = useState<number | null>(null);
  const [manualShipments, setManualShipments] = useState<ManualShipment[]>([]);
  const [manualLoading, setManualLoading] = useState(true);
  const [manualError, setManualError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = statusFilter ? `?status=${statusFilter}` : "";
      const res = await fetch(`/api/quotes/shipments${qs}`, { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as
        | { data?: Shipment[]; detail?: string; message?: string }
        | null;
      if (!res.ok) throw new Error(json?.detail || json?.message || "No se pudieron cargar los envíos.");
      setShipments(json?.data ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar los envíos.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  const loadFedex = useCallback(async () => {
    setFedexLoading(true);
    setFedexError("");
    try {
      const response = await fetch("/api/fedex/shipments", { cache: "no-store" });
      const data = (await response.json().catch(() => null)) as
        | { shipments?: FedexHistoryShipment[]; can_resolve?: boolean; can_notify?: boolean; detail?: string }
        | null;
      if (!response.ok) {
        throw new Error(data?.detail || "No se pudo cargar el historial FedEx.");
      }
      setFedexShipments(data?.shipments ?? []);
      setCanResolveFedex(data?.can_resolve ?? false);
      setCanNotifyFedex(data?.can_notify ?? false);
    } catch (reason) {
      setFedexError(reason instanceof Error ? reason.message : "No se pudo cargar el historial FedEx.");
    } finally {
      setFedexLoading(false);
    }
  }, []);

  const loadManual = useCallback(async () => {
    setManualLoading(true);
    setManualError("");
    try {
      const response = await fetch("/api/cargobase/manual-shipments", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.shipments)) {
        throw new Error(data.detail || "No se pudieron cargar los CB sin carrier.");
      }
      setManualShipments(data.shipments);
    } catch (reason) {
      setManualError(reason instanceof Error ? reason.message : "No se pudieron cargar los CB.");
    } finally {
      setManualLoading(false);
    }
  }, []);

  async function resolveFedexShipment(
    shipment: FedexHistoryShipment,
    action: "confirm_created" | "confirm_not_created"
  ) {
    const trackingNumber =
      action === "confirm_created"
        ? window.prompt("Ingresa el número de rastreo confirmado en FedEx:")
        : undefined;
    if (action === "confirm_created" && !trackingNumber) return;
    const verified = window.confirm(
      action === "confirm_created"
        ? "Confirma que verificaste en FedEx que el envío ya fue creado."
        : "Confirma que verificaste en FedEx que el envío NO fue creado."
    );
    if (!verified) return;
    const note = window.prompt("Agrega una nota de verificación para la auditoría:");
    if (!note?.trim()) return;

    try {
      const response = await fetch(`/api/fedex/shipments/${shipment.id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, tracking_number: trackingNumber, note }),
      });
      const data = (await response.json().catch(() => null)) as { detail?: string } | null;
      if (!response.ok) throw new Error(data?.detail || "No se pudo resolver el envío.");
      await loadFedex();
    } catch (reason) {
      setFedexError(reason instanceof Error ? reason.message : "No se pudo resolver el envío.");
    }
  }

  async function refreshFedexTracking(shipment: FedexHistoryShipment) {
    setTrackingBusyId(shipment.id);
    setFedexError("");
    try {
      const response = await fetch(`/api/fedex/shipments/${shipment.id}/track`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = (await response.json().catch(() => null)) as
        | { status?: FedexHistoryShipment["tracking"]["status"]; description?: string; location?: string; updated_at?: string; detail?: string }
        | null;
      const trackingStatus = data?.status;
      if (!response.ok || !trackingStatus) {
        throw new Error(data?.detail || "No se pudo actualizar el rastreo FedEx.");
      }
      setFedexShipments((current) =>
        current.map((item) =>
          item.id === shipment.id
            ? {
                ...item,
                tracking: {
                  status: trackingStatus,
                  description: data?.description ?? "",
                  location: data?.location ?? "",
                  updated_at: data?.updated_at ?? null,
                },
              }
            : item
        )
      );
    } catch (reason) {
      setFedexError(reason instanceof Error ? reason.message : "No se pudo actualizar el rastreo FedEx.");
    } finally {
      setTrackingBusyId(null);
    }
  }

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) {
        void load();
        void loadFedex();
        void loadManual();
      }
    });
    return () => {
      active = false;
    };
  }, [load, loadFedex, loadManual]);

  useEffect(() => {
    let active = true;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("gmail_connected") && !url.searchParams.has("gmail_error")) {
      return () => { active = false; };
    }
    queueMicrotask(() => {
      if (!active) return;
      try {
        const storedId = sessionStorage.getItem("gpc-gmail-shipment-id");
        const shipmentId = Number(storedId);
        if (Number.isInteger(shipmentId) && shipmentId > 0) setGmailShipmentId(shipmentId);
        sessionStorage.removeItem("gpc-gmail-shipment-id");
      } catch {
        setFedexError("No se pudo restaurar la conversación seleccionada después de autorizar Gmail.");
      }
    });
    return () => { active = false; };
  }, []);

  const filteredShipments = shipments.filter((shipment) =>
    routeKind(shipment.origin?.country_code, shipment.destination?.country_code) === routeFilter &&
    (!carrierFilter || shipment.provider?.toLowerCase() === carrierFilter)
  );
  const filteredFedex = fedexShipments.filter((shipment) =>
    routeKind(shipment.origin?.country_code, shipment.destination?.country_code) === routeFilter &&
    (!carrierFilter || carrierFilter === "fedex") &&
    (!trackingStatusFilter ||
      (shipment.status === "created" && shipment.tracking?.status === trackingStatusFilter))
  );
  const filteredManual = manualShipments.filter((shipment) =>
    routeKind(shipment.origin_country, shipment.destination_country) === routeFilter &&
    (!carrierFilter || carrierFilter === "manual")
  );
  const showQuotes = !carrierFilter || !["fedex", "manual"].includes(carrierFilter);
  const showFedex = !carrierFilter || carrierFilter === "fedex";
  const showManual = !carrierFilter || carrierFilter === "manual";

  return (
    <main className="min-h-screen bg-slate-100 p-4 text-slate-900 dark:bg-[#030712] dark:text-white sm:p-6 lg:p-8">
      <div className="mx-auto max-w-[1600px] space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <PackageSearch className="h-6 w-6 text-[#C1374A]" />
            <div>
              <h1 className="text-2xl font-extrabold">Mis envíos</h1>
              <p className="text-sm text-slate-600 dark:text-white/70">
                Consulta por ruta y operador de envío.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Estatus de envíos cotizados"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-white/20 dark:bg-slate-900 dark:text-white"
            >
              <option value="">Estatus de envíos cotizados: todos</option>
              <option value="pending">Pendiente</option>
              <option value="booked">Guía generada</option>
              <option value="canceled">Cancelado</option>
            </select>
            <button
              type="button"
              onClick={() => {
                void load();
                void loadFedex();
                void loadManual();
              }}
              disabled={loading || fedexLoading || manualLoading}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50 dark:border-white/20 dark:bg-white/10 dark:hover:bg-white/15"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Actualizar
            </button>
            <Link
              href="/solicitar-cotizacion"
              className="inline-flex h-10 items-center rounded-xl bg-[#C1374A] px-4 text-sm font-semibold text-white hover:bg-[#9F2436]"
            >
              Nuevo envío
            </Link>
          </div>
        </header>

        <div className="flex flex-wrap items-center gap-2">
          {([
            ["national", "Nacionales"], ["international", "Internacionales"],
            ["unknown", "Por clasificar"],
          ] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={routeFilter === value}
              onClick={() => setRouteFilter(value)}
              className={`rounded-xl px-4 py-2 text-sm font-semibold ${routeFilter === value ? "bg-[#C1374A] text-white" : "border border-slate-300 bg-white text-slate-700 dark:bg-slate-900 dark:text-white"}`}>
              {label}
            </button>
          ))}
          <label className="ml-auto text-sm">
            Carrier / plataforma{" "}
            <select value={carrierFilter} onChange={(event) => setCarrierFilter(event.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 dark:bg-slate-900">
              <option value="">Todos</option>
              <option value="skydropx">Skydropx</option>
              <option value="fedex">FedEx</option>
              <option value="dhl">DHL</option>
              <option value="manual">Sin carrier</option>
            </select>
          </label>
          <label className="text-sm">
            Estado de rastreo (FedEx){" "}
            <select
              aria-label="Estado de rastreo FedEx"
              value={trackingStatusFilter}
              onChange={(event) => setTrackingStatusFilter(event.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 dark:bg-slate-900"
            >
              <option value="">Todos los estados</option>
              <option value="pending">Pendiente de entrega a FedEx</option>
              <option value="received">Recolectado / recibido por FedEx</option>
              <option value="in_transit">En tránsito</option>
              <option value="delivered">Entregado</option>
              <option value="delayed">Retrasado / excepción</option>
              <option value="unknown">Estado desconocido</option>
            </select>
          </label>
        </div>
        {routeFilter === "unknown" && (
          <p className="text-sm text-slate-600 dark:text-white/70">
            Estos registros no tienen países de origen y destino identificables.
          </p>
        )}
        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-400/30 dark:bg-rose-500/10 dark:text-rose-300">
            <AlertCircle className="h-4 w-4" />
            {error}
          </div>
        )}

        {showQuotes && <div className="overflow-x-auto rounded-2xl border border-slate-300 bg-white shadow-md dark:border-white/15 dark:bg-white/[0.06]">
          <h2 className="px-4 pt-4 text-xl font-bold">Envíos cotizados</h2>
          <table className="w-full min-w-[1000px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/60">
              <tr>
                <th className="w-8 px-3 py-3" />
                <th className="px-3 py-3">Envío</th>
                <th className="px-3 py-3">Fecha</th>
                <th className="px-3 py-3">Paquetería</th>
                <th className="px-3 py-3">Origen</th>
                <th className="px-3 py-3">Destino</th>
                <th className="px-3 py-3">Paquetes</th>
                <th className="px-3 py-3">Peso cobrable</th>
                <th className="px-3 py-3">Precio</th>
                <th className="px-3 py-3">Estatus</th>
                <th className="px-3 py-3 text-center">Guía</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/10">
              {loading && shipments.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-3 py-8 text-center text-slate-500 dark:text-white/60">
                    Cargando envíos...
                  </td>
                </tr>
              )}

              {!loading && filteredShipments.length === 0 && !error && (
                <tr>
                  <td colSpan={11} className="px-3 py-8 text-center text-slate-500 dark:text-white/60">
                    No hay envíos cotizados en esta sección.
                  </td>
                </tr>
              )}

              {filteredShipments.map((s) => {
                const open = openId === s.id;
                const st = STATUS_LABEL[s.status] ?? { text: s.status, cls: "bg-slate-100 text-slate-700" };
                const hasInsurance = s.parcels.some((p) => p.package_protected);
                return (
                  <Fragment key={s.id}>
                    <tr
                      onClick={() => setOpenId(open ? null : s.id)}
                      className="cursor-pointer hover:bg-slate-50 dark:hover:bg-white/[0.04]"
                    >
                      <td className="px-3 py-3 text-slate-400">
                        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </td>
                      <td className="px-3 py-3 font-semibold">#{s.id}</td>
                      <td className="px-3 py-3 whitespace-nowrap">{formatDate(s.created_at)}</td>
                      <td className="px-3 py-3">
                        <p className="font-medium">{s.carrier || "-"}</p>
                        <p className="text-xs text-slate-500 dark:text-white/60">
                          {s.service}
                          {s.estimated_days ? ` · ${s.estimated_days} día(s)` : ""}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        {place(s.origin)}
                        <p className="text-xs text-slate-500 dark:text-white/60">C.P. {s.origin.postal_code}</p>
                      </td>
                      <td className="px-3 py-3">
                        {place(s.destination)}
                        <p className="text-xs text-slate-500 dark:text-white/60">
                          {s.destination.contact_name}
                        </p>
                      </td>
                      <td className="px-3 py-3">{s.parcels.length}</td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {s.weight_summary?.chargeable_kg != null
                          ? `${Number(s.weight_summary.chargeable_kg).toFixed(2)} kg`
                          : "-"}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <p className="font-semibold text-[#C1374A]">{formatPrice(s)}</p>
                        {hasInsurance && (
                          <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-500/15 dark:text-sky-200">
                            <ShieldCheck className="h-3 w-3" />
                            Asegurado {formatMXN(insuredTotal(s))}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${st.cls}`}>
                          {st.text}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center">
                        {s.label_url ? (
                          <a
                            href={s.label_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            download
                            onClick={(e) => e.stopPropagation()}
                            title="Descargar guía"
                            aria-label={`Descargar guía del envío ${s.id}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white text-[#C1374A] hover:bg-rose-50 dark:border-white/20 dark:bg-white/10 dark:text-[#FF9AAA] dark:hover:bg-white/15"
                          >
                            <Download className="h-4 w-4" />
                          </a>
                        ) : (
                          <span
                            title="La guía aún no está disponible"
                            aria-label="Guía no disponible"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex h-8 w-8 cursor-not-allowed items-center justify-center rounded-lg border border-slate-200 text-slate-300 dark:border-white/10 dark:text-white/25"
                          >
                            <Download className="h-4 w-4" />
                          </span>
                        )}
                      </td>
                    </tr>

                    {open && (
                      <tr className="bg-slate-50/70 dark:bg-white/[0.03]">
                        <td />
                        <td colSpan={10} className="space-y-3 px-3 py-4">
                          <div className="grid gap-4 md:grid-cols-2">
                            {(["origin", "destination"] as const).map((k) => {
                              const a = s[k];
                              return (
                                <div
                                  key={k}
                                  className="rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-white/15 dark:bg-white/[0.06]"
                                >
                                  <p className="mb-1 font-bold uppercase text-slate-500 dark:text-white/60">
                                    {k === "origin" ? "Origen" : "Destino"}
                                  </p>
                                  <p>
                                    {a.street} {a.exterior_number}, {a.area}
                                  </p>
                                  <p>
                                    {a.city}, {a.state} · C.P. {a.postal_code}
                                  </p>
                                  <p>
                                    {a.contact_name} · {a.contact_phone}
                                  </p>
                                  {a.company_name && <p>{a.company_name}</p>}
                                </div>
                              );
                            })}
                          </div>

                          <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-white/15 dark:bg-white/[0.06]">
                            <p className="mb-2 font-bold uppercase text-slate-500 dark:text-white/60">
                              Paquetes y contenido
                            </p>
                            <ul className="divide-y divide-slate-100 dark:divide-white/10">
                              {s.parcels.map((p, i) => (
                                <li key={i} className="flex flex-wrap justify-between gap-2 py-1.5">
                                  <span>
                                    <strong>{i + 1}.</strong> {p.contents_description}
                                    {p.consignment_note ? ` · Carta Porte ${p.consignment_note}` : ""}
                                  </span>
                                  <span className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-white/70">
                                    <span>
                                      {p.length_cm}×{p.width_cm}×{p.height_cm} cm · {Number(p.weight_kg)} kg
                                      {Number(p.declared_value) > 0
                                        ? ` · Valor ${formatMXN(p.declared_value)}`
                                        : ""}
                                    </span>
                                    {p.package_protected ? (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-500/15 dark:text-sky-200">
                                        <ShieldCheck className="h-3 w-3" />
                                        Con seguro · {formatMXN(p.declared_value)}
                                      </span>
                                    ) : (
                                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-white/10 dark:text-white/70">
                                        Sin seguro
                                      </span>
                                    )}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>

                          {s.notes && <p className="text-xs">Notas: {s.notes}</p>}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>}

        {showFedex && <section className="space-y-3 rounded-2xl border border-slate-300 bg-white p-4 shadow-md dark:border-white/15 dark:bg-white/[0.06] sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-bold">Envíos FedEx</h2>
              <p className="text-sm text-slate-600 dark:text-white/70">
              Historial de guías creadas desde Cargobase. El estado se consulta a FedEx al pulsar
              “Actualizar rastreo”; crear una etiqueta no confirma que FedEx tenga el paquete.
              </p>
            </div>
            <span className="text-sm text-slate-500 dark:text-white/60">
              {filteredFedex.length} {filteredFedex.length === 1 ? "registro" : "registros"}
            </span>
          </div>

          {fedexError && (
            <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-200">
              {fedexError}
            </p>
          )}
          {fedexLoading && fedexShipments.length === 0 && (
            <p className="py-4 text-sm text-slate-500 dark:text-white/60">Cargando historial FedEx...</p>
          )}
          {!fedexLoading && filteredFedex.length === 0 && !fedexError && (
            <p className="py-4 text-sm text-slate-500 dark:text-white/60">No hay envíos FedEx en esta sección.</p>
          )}

          {filteredFedex.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1200px] table-fixed text-left text-sm">
                <colgroup>
                  <col className="w-[10%]" />
                  <col className="w-[12%]" />
                  <col className="w-[15%]" />
                  <col className="w-[11%]" />
                  <col className="w-[13%]" />
                  <col className="w-[17%]" />
                  <col className="w-[22%]" />
                </colgroup>
                <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500 dark:border-white/10 dark:text-white/60">
                  <tr>
                    <th className="px-3 py-3">CB / Fecha</th>
                    <th className="px-3 py-3">Servicio</th>
                    <th className="px-3 py-3">Origen → Destino</th>
                    <th className="px-3 py-3">Guía</th>
                    <th className="px-3 py-3">Estatus</th>
                    <th className="px-3 py-3">Estado de rastreo</th>
                    <th className="px-3 py-3">Etiquetas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                  {filteredFedex.map((shipment) => (
                    <tr key={shipment.id} className="align-top">
                      <td className="px-3 py-3">
                        {shipment.status === "created" && shipment.labels.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              const next = gmailShipmentId === shipment.id ? null : shipment.id;
                              setGmailShipmentId(next);
                              try {
                                if (next === null) sessionStorage.removeItem("gpc-gmail-shipment-id");
                                else sessionStorage.setItem("gpc-gmail-shipment-id", String(next));
                              } catch {
                                setFedexError("No se pudo guardar la conversación seleccionada en este navegador.");
                              }
                            }}
                            aria-expanded={gmailShipmentId === shipment.id}
                            className="font-semibold text-[#C1374A] underline decoration-dotted underline-offset-2"
                          >
                            {shipment.cb_number}
                          </button>
                        ) : (
                          <strong>{shipment.cb_number}</strong>
                        )}
                        <p className="text-xs text-slate-500 dark:text-white/60">{formatDate(shipment.created_at)}</p>
                        {shipment.gmail_reply_status && (
                          <span className={`mt-1 inline-flex rounded-full px-2 py-1 text-[11px] font-semibold ${
                            shipment.gmail_reply_status === "sent"
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200"
                              : shipment.gmail_reply_status === "failed"
                                ? "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-200"
                                : "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"
                          }`}>
                            {shipment.gmail_reply_status === "sent"
                              ? "Respuesta Gmail enviada"
                              : shipment.gmail_reply_status === "uncertain"
                                ? "Respuesta Gmail por verificar"
                                : shipment.gmail_reply_status === "sending"
                                  ? "Respuesta Gmail en curso"
                                  : "Respuesta Gmail no enviada"}
                          </span>
                        )}
                      </td>
                      <td className="break-words [overflow-wrap:anywhere] px-3 py-3">
                        {shipment.service_type}
                        <p className="text-xs text-slate-500 dark:text-white/60">
                          {shipment.package_count} paquete(s)
                        </p>
                      </td>
                      <td className="break-words [overflow-wrap:anywhere] px-3 py-3">
                        {[shipment.origin, shipment.destination]
                          .map((place) => [place.city, place.state, place.country_code].filter(Boolean).join(", ") || "?")
                          .join(" → ")}
                      </td>
                      <td className="px-3 py-3">
                        {shipment.tracking_number
                          ? <CopyableTrackingNumber trackingNumber={shipment.tracking_number} />
                          : <span className="text-slate-500 dark:text-white/60">Por verificar</span>}
                      </td>
                      <td className="break-words [overflow-wrap:anywhere] px-3 py-3">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                          shipment.status === "created"
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200"
                            : shipment.status === "failed"
                              ? "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-200"
                              : "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"
                        }`}>
                          {shipment.status_label}
                        </span>
                        {(shipment.warning || shipment.error_detail) && (
                          <p className="mt-2 max-w-xs text-xs text-amber-800 dark:text-amber-200">
                            {shipment.warning || shipment.error_detail}
                          </p>
                        )}
                        {shipment.resolution_note && (
                          <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-white/60">
                            Verificación: {shipment.resolution_note}
                            {shipment.resolved_by_email && ` · ${shipment.resolved_by_email}`}
                            {shipment.resolved_at && ` · ${formatDate(shipment.resolved_at)}`}
                          </p>
                        )}
                        {canResolveFedex && shipment.status === "uncertain" && (
                          <div className="mt-2 flex flex-col items-start gap-2">
                            <button
                              type="button"
                              onClick={() => void resolveFedexShipment(shipment, "confirm_created")}
                              className="text-xs font-semibold text-emerald-700 underline dark:text-emerald-300"
                            >
                              Confirmar creado
                            </button>
                            <button
                              type="button"
                              onClick={() => void resolveFedexShipment(shipment, "confirm_not_created")}
                              className="text-xs font-semibold text-rose-700 underline dark:text-rose-300"
                            >
                              Confirmar no creado
                            </button>
                          </div>
                        )}
                        {shipment.status === "created" && (
                          <FedexCreationNotification
                            key={`${shipment.id}-${shipment.notification_status}`}
                            shipmentId={shipment.id}
                            initialStatus={shipment.notification_status}
                            initialError={shipment.notification_error}
                            canRetry={canNotifyFedex}
                          />
                        )}
                      </td>
                      <td className="break-words [overflow-wrap:anywhere] px-3 py-3">
                        {shipment.status === "created" ? (
                          <>
                            <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
                              TRACKING_STATUS_LABEL[shipment.tracking?.status ?? "unknown"]?.cls ??
                              TRACKING_STATUS_LABEL.unknown.cls
                            }`}>
                              {TRACKING_STATUS_LABEL[shipment.tracking?.status ?? "unknown"]?.text ??
                                TRACKING_STATUS_LABEL.unknown.text}
                            </span>
                            {!shipment.tracking?.updated_at && (
                              <p className="mt-1 text-xs text-slate-500 dark:text-white/60">
                                Rastreo sin consultar; la guía creada no confirma la entrega a FedEx.
                              </p>
                            )}
                            {shipment.tracking?.description && (
                              <p className="mt-1 max-w-xs text-xs text-slate-600 dark:text-white/70">
                                {shipment.tracking.description}
                                {shipment.tracking.location ? ` · ${shipment.tracking.location}` : ""}
                              </p>
                            )}
                            {shipment.tracking?.updated_at && (
                              <p className="mt-1 text-[11px] text-slate-500 dark:text-white/50">
                                Consultado {formatDate(shipment.tracking.updated_at)}
                              </p>
                            )}
                            <button
                              type="button"
                              onClick={() => void refreshFedexTracking(shipment)}
                              disabled={trackingBusyId !== null}
                              className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#C1374A] underline disabled:opacity-50"
                            >
                              <RefreshCw className={`h-3 w-3 ${trackingBusyId === shipment.id ? "animate-spin" : ""}`} />
                              {trackingBusyId === shipment.id ? "Consultando..." : "Actualizar rastreo"}
                            </button>
                          </>
                        ) : (
                          <span className="text-xs text-slate-500 dark:text-white/60">No disponible</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-2">
                          {shipment.labels.map((label, index) => (
                            <a
                              key={label.id}
                              href={`/api/fedex/shipments/labels/${label.id}`}
                              download={label.file_name}
                              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold text-[#C1374A] dark:border-white/20"
                            >
                              <Download className="h-3.5 w-3.5" /> Etiqueta {index + 1}
                            </a>
                          ))}
                          {shipment.labels.length === 0 && <span className="text-xs text-slate-400">No disponible</span>}
                        </div>
                        {canNotifyFedex && shipment.status === "created" &&
                          shipment.tracking_number && shipment.labels.length > 0 && (
                            <FedexLabelEmail
                              cbNumber={shipment.cb_number}
                              trackingNumber={shipment.tracking_number}
                            />
                          )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {gmailShipmentId !== null && (() => {
            const shipment = filteredFedex.find((item) => item.id === gmailShipmentId);
            return shipment ? (
              <GmailConversationSearch
                key={shipment.id}
                shipment={{ id: shipment.id, cb_number: shipment.cb_number }}
                onClose={() => {
                  setGmailShipmentId(null);
                  try {
                    sessionStorage.removeItem("gpc-gmail-shipment-id");
                  } catch {
                    setFedexError("No se pudo limpiar la conversación seleccionada del navegador.");
                  }
                }}
              />
            ) : null;
          })()}
        </section>}
        {showManual && (
          <>
            {manualError && <p role="alert" className="text-sm text-rose-700">{manualError}</p>}
            {manualLoading ? <p className="text-sm">Cargando CB sin carrier...</p> :
              !manualError && <ManualShipmentHistory shipments={filteredManual} onUpdate={(updated) => {
                setManualShipments((current) => current.map((item) => item.id === updated.id ? updated : item));
              }} />}
          </>
        )}
      </div>
    </main>
  );
}