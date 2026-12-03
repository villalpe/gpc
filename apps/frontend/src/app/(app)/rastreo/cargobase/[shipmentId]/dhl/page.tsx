"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import FedexNotificationPreferences from "@/components/tracking/FedexNotificationPreferences";
import { fedexDraftFromCargobase, type FedexDraft, type FedexParty } from "@/lib/cargobase/fedex";
import { rateValidationErrors } from "@/lib/cargobase/fedex-rate-errors";

type Product = {
  productCode?: string;
  productName?: string;
  totalPrice?: { price?: number; priceCurrency?: string; currencyType?: string }[];
  deliveryCapabilities?: { estimatedDeliveryDateAndTime?: string; totalTransitDays?: number | string };
};
const card = "space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/15 dark:bg-white/[0.06]";
const input = "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-white/20 dark:bg-slate-900 dark:text-white";

export default function DhlReviewPage() {
  const params = useParams<{ shipmentId: string }>();
  const router = useRouter();
  const cb = String(params.shipmentId ?? "").toUpperCase();
  const [draft, setDraft] = useState<FedexDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rateError, setRateError] = useState("");
  const [products, setProducts] = useState<Product[] | null>(null);
  const [resultKey, setResultKey] = useState("");
  const [querying, setQuerying] = useState(false);
  const [time, setTime] = useState("");
  const [offset, setOffset] = useState("");
  const [customs, setCustoms] = useState("");
  const [value, setValue] = useState("");
  const [currency, setCurrency] = useState("");
  const [, setPreferencesReady] = useState(false);

  const updateRequester = useCallback((email: string) => {
    setDraft((current) => current ? { ...current, recipient_email: email } : current);
  }, []);

  useEffect(() => {
    let active = true;
    if (!/^S\d{9}$/.test(cb)) return () => { active = false; };
    fetch(`/api/cargobase/requests/${encodeURIComponent(cb)}`)
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.detail || "No se pudo cargar el CB.");
        return data;
      })
      .then((data: unknown) => { if (active) setDraft(fedexDraftFromCargobase(data, cb)); })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "No se pudo cargar el CB.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [cb]);

  function updateParty(which: "sender" | "recipient", field: keyof FedexParty, value: string) {
    setDraft((current) => current ? {
      ...current,
      [which]: { ...current[which], [field]: field === "street_lines" ? [value] : value },
    } : current);
  }

  if (!/^S\d{9}$/.test(cb)) return <p role="alert">Número CB inválido.</p>;
  if (loading) return <p>Cargando datos de Cargobase...</p>;
  if (!draft) return <p role="alert">{error}</p>;

  const key = JSON.stringify({ draft, time, offset, customs, value, currency });

  async function getRates() {
    if (!draft) return;
    if (!time || !offset || !customs) {
      setRateError("Indica la hora y zona horaria del origen y si requiere declaración aduanal.");
      return;
    }
    setQuerying(true);
    setRateError("");
    setProducts(null);
    try {
      const response = await fetch("/api/dhl/rates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planned_date_time: `${draft.ship_date}T${time}:00 GMT${offset}`,
          sender: draft.sender,
          recipient: draft.recipient,
          packages: draft.packages,
          is_customs_declarable: customs === "yes",
          ...(customs === "yes" ? { declared_value: value, declared_currency: currency } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        const detail = rateValidationErrors(data).join(" ") || data.detail || "No se pudo consultar DHL.";
        const code = typeof data.upstream_status === "number" ? ` (DHL HTTP ${data.upstream_status})` : "";
        throw new Error(`${detail}${code}`);
      }
      if (!Array.isArray(data.products)) throw new Error("DHL devolvió un formato inesperado.");
      setProducts(data.products);
      setResultKey(key);
    } catch (reason) {
      setRateError(reason instanceof Error ? reason.message : "No se pudo consultar DHL.");
    } finally {
      setQuerying(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-10">
      <button type="button" onClick={() => router.back()} className="text-sm font-semibold text-[#C1374A]">Volver a Cargobase</button>
      <header className={card}>
        <h1 className="text-2xl font-bold">DHL Express · CB {cb}</h1>
        <p className="text-sm">Prueba sandbox: revisa los datos y consulta tarifas y tiempos estimados. Todavía no se crean guías ni se envían correos DHL.</p>
      </header>
      {error && <p role="alert">{error}</p>}
      {(["sender", "recipient"] as const).map((which) => {
        const party = draft[which];
        const fields: { key: keyof FedexParty; label: string }[] = [
          { key: "company_name", label: "Empresa" }, { key: "person_name", label: "Contacto" },
          { key: "phone_number", label: "Teléfono" }, { key: "email_address", label: "Correo" },
          { key: "street_lines", label: "Calle" }, { key: "city", label: "Ciudad" },
          { key: "state", label: "Estado" }, { key: "postal_code", label: "Código postal" },
          { key: "country_code", label: "País (ISO)" },
        ];
        return <section className={card} key={which}>
          <h2 className="font-bold">{which === "sender" ? "Remitente" : "Destinatario"}</h2>
          <div className="grid gap-3 sm:grid-cols-2">{fields.map(({ key: field, label }) => (
            <label key={field} className="text-sm">{label}
              <input className={input} value={field === "street_lines" ? party.street_lines.join(" ") : party[field] as string}
                onChange={(event) => updateParty(which, field, event.target.value)} />
            </label>
          ))}</div>
        </section>;
      })}
      <section className={card}>
        <h2 className="font-bold">Paquetes</h2>
        {draft.packages.map((pkg, index) => (
          <div key={index} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3">
            {(["quantity", "weight", "length", "width", "height"] as const).map((field) => (
              <label key={field} className="text-sm">{{ quantity: "Cantidad", weight: "Peso", length: "Largo", width: "Ancho", height: "Alto" }[field]}
                <input className={input} type="number" min="0" step="any" value={pkg[field]} onChange={(event) => {
                  const next = [...draft.packages];
                  next[index] = { ...pkg, [field]: event.target.value };
                  setDraft({ ...draft, packages: next });
                }} />
              </label>
            ))}
            {(["weight_units", "dimension_units"] as const).map((field) => (
              <label key={field} className="text-sm">{field === "weight_units" ? "Unidad de peso" : "Unidad de dimensiones"}
                <select className={input} value={pkg[field]} onChange={(event) => {
                  const next = [...draft.packages];
                  next[index] = { ...pkg, [field]: event.target.value };
                  setDraft({ ...draft, packages: next });
                }}>
                  <option value="">Selecciona</option>
                  {(field === "weight_units" ? ["KG", "LB"] : ["CM", "IN"]).map((unit) => <option key={unit}>{unit}</option>)}
                </select>
              </label>
            ))}
            <button type="button" className="self-end rounded border px-3 py-2 text-sm"
              onClick={() => setDraft({ ...draft, packages: draft.packages.filter((_, i) => i !== index) })}>
              Quitar paquete
            </button>
          </div>
        ))}
        {!draft.packages.length && <p>El CB no contiene paquetes; agrega uno para cotizar.</p>}
        <button type="button" className="rounded border px-3 py-2" onClick={() => setDraft({
          ...draft, packages: [...draft.packages, { quantity: "1", weight: "", weight_units: "KG", length: "", width: "", height: "", dimension_units: "CM", customs_items: [] }],
        })}>Agregar paquete</button>
      </section>
      <section className={card}>
        <h2 className="font-bold">Tarifas y tiempos DHL · sandbox</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Fecha de envío<input className={input} type="date" value={draft.ship_date} onChange={(event) => setDraft({ ...draft, ship_date: event.target.value })} /></label>
          <label>Hora de envío en el origen<input className={input} type="time" value={time} onChange={(event) => setTime(event.target.value)} /></label>
          <label>Zona horaria del origen (desfase UTC)<input className={input} placeholder="Ej. -06:00" value={offset} onChange={(event) => setOffset(event.target.value)} /></label>
          <label>¿Requiere declaración aduanal?
            <select className={input} value={customs} onChange={(event) => setCustoms(event.target.value)}>
              <option value="">Selecciona</option><option value="yes">Sí</option><option value="no">No</option>
            </select>
          </label>
          {customs === "yes" && <>
            <label>Valor declarado<input className={input} type="number" min="0" step="0.01" value={value} onChange={(event) => setValue(event.target.value)} /></label>
            <label>Moneda (ISO)<input className={input} placeholder="USD" value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase())} /></label>
          </>}
        </div>
        <button type="button" disabled={querying} onClick={() => void getRates()} className="rounded-lg bg-[#C1374A] px-4 py-2 font-semibold text-white disabled:opacity-50">{querying ? "Consultando..." : "Consultar tarifas DHL"}</button>
        {rateError && <p role="alert" className="text-rose-700">{rateError}</p>}
        {products && key === resultKey && (products.length ? products.map((product, index) => (
          <div key={`${product.productCode}-${index}`} className="rounded border p-3 text-sm">
            <strong>{product.productName || product.productCode || "Servicio DHL"}</strong>
            {!product.totalPrice?.length && <p>Tarifa no disponible.</p>}
            {product.totalPrice?.map((price, i) => <p key={i}>{price.price ?? "—"} {price.priceCurrency} {price.currencyType && `(${price.currencyType})`}</p>)}
            <p>Entrega estimada: {product.deliveryCapabilities?.estimatedDeliveryDateAndTime || "No disponible"}</p>
            <p>Tránsito estimado: {product.deliveryCapabilities?.totalTransitDays ?? "No disponible"} días</p>
          </div>
        )) : <p>DHL no devolvió servicios para los datos consultados.</p>)}
      </section>
      <FedexNotificationPreferences
        carrier="dhl" cbNumber={cb} senderEmail={draft.sender.email_address}
        recipientEmail={draft.recipient.email_address} requesterEmail={draft.recipient_email}
        onRequesterEmailChange={updateRequester} onReadyChange={setPreferencesReady}
      />
    </div>
  );
}
