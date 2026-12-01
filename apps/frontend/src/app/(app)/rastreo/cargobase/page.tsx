"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Download, Send } from "lucide-react";
import TrackingHeader from "@/components/tracking/TrackingHeader";
import { buildSheet, type Sheet } from "@/lib/cargobase/sheet";
import { downloadSheetPdf } from "@/lib/cargobase/pdf";
import { isManualQuote } from "@/lib/cargobase/manual-quote";
import {
  carrierAvailability,
  skydropxPrefillFromCargobase,
  SKYDROPX_PREFILL_KEY,
} from "@/lib/cargobase/carriers";

type Quote = {
  quote_reference: string;
  freight: string;
  quote_title: string;
  status: string;
};

type QuotesResponse = {
  shipment: string;
  count: number;
  quotes: Quote[];
};

type ManualShipment = {
  id: number;
  cb_number: string;
  quote_reference: string;
  proof_name: string;
};

async function fetchManualShipments(): Promise<ManualShipment[]> {
  const response = await fetch("/api/cargobase/manual-shipments");
  const data = await response.json();
  if (!response.ok || !Array.isArray(data.shipments)) {
    throw new Error(data.detail || "No se pudieron cargar los CB guardados.");
  }
  return data.shipments;
}

const CB_NUMBER = /^S\d{9}$/;

const CARRIER_ACTIONS = [
  { id: "fedex", label: "Crear envío FedEx" },
  { id: "dhl", label: "Crear envío DHL" },
  { id: "skydropx", label: "Crear envío Skydropx" },
] as const;

const card =
  "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/15 dark:bg-white/[0.06]";
const muted = "text-xs text-slate-500 dark:text-white/60";
function val(value: unknown): string {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "boolean") return value ? "Sí" : "No";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "-";
  return String(value);
}

function statusClass(status: string) {
  switch (status.toLowerCase()) {
    case "booked":
      return "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300";
    case "submitted":
      return "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300";
    case "lost":
    case "canceled":
    case "cancelled":
      return "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300";
    default:
      return "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-white/80";
  }
}

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <p className={muted}>{label}</p>
      <p className="break-words text-sm font-medium">{children}</p>
    </div>
  );
}

function SheetView({ sheet }: { sheet: Sheet }) {
  return (
    <>
      <article className={card}>
        <p className={`${muted} uppercase tracking-wide`}>Shipment</p>
        <h2 className="text-lg font-bold">{sheet.shipmentId}</h2>
        <p className="text-sm text-slate-600 dark:text-white/70">
          {sheet.title}
        </p>
      </article>

      {sheet.sections.map((section) => (
        <article key={section.title} className={card}>
          <h2 className="mb-3 font-semibold">{section.title}</h2>
          <div className="space-y-4">
            {section.groups.map((group, index) => (
              <div
                key={`${group.heading ?? section.title}-${index}`}
                className={
                  index > 0
                    ? "border-t border-slate-100 pt-4 dark:border-white/10"
                    : ""
                }
              >
                {group.heading && (
                  <p className="mb-3 text-sm font-semibold">{group.heading}</p>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  {group.rows.map((row) => (
                    <Field key={row.label} label={row.label}>
                      {row.value}
                    </Field>
                  ))}
                </div>

                {group.customsRows && (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full border-collapse text-sm">
                      <tbody>
                        {group.customsRows.map((row, rowIndex) => (
                          <tr
                            key={rowIndex}
                            className={
                              rowIndex === 2
                                ? "border-y-2 border-double border-slate-200 dark:border-white/20"
                                : "border-b border-slate-100 dark:border-white/10"
                            }
                          >
                            {row.map((cell, cellIndex) => (
                              <td
                                key={cellIndex}
                                className={`px-3 py-2 ${
                                  cellIndex === 0
                                    ? "font-semibold text-slate-700 dark:text-white/80"
                                    : ""
                                }`}
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        </article>
      ))}
    </>
  );
}

function httpError(status: number, fallback: string, what: string) {
  if (status === 401) {
    return "Sesión expirada o token de Cargobase inválido (401).";
  }
  if (status === 403) {
    return `No tienes permiso para consultar ${what} en Cargobase (403).`;
  }
  if (status === 404) {
    return `No se encontró ${what} en Cargobase (404).`;
  }
  return fallback;
}

export default function RastreoCargobasePage() {
  const router = useRouter();
  const [requestId, setRequestId] = useState("");
  const [searchedId, setSearchedId] = useState("");
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState("");
  const [pdfError, setPdfError] = useState("");
  const [notice, setNotice] = useState("");
  const [quotesError, setQuotesError] = useState("");
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [selectedQuote, setSelectedQuote] = useState<string | null>(null);
  const [manualShipments, setManualShipments] = useState<ManualShipment[]>([]);
  const [manualReady, setManualReady] = useState(false);
  const [manualError, setManualError] = useState("");
  const [manualNotice, setManualNotice] = useState("");
  const [manualBusy, setManualBusy] = useState(false);

  const loadManualShipments = useCallback(async () => {
    try {
      setManualShipments(await fetchManualShipments());
      setManualError("");
      setManualReady(true);
    } catch (reason) {
      setManualReady(false);
      setManualError(reason instanceof Error ? reason.message : "No se pudieron cargar los CB guardados.");
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchManualShipments().then((items) => {
      if (active) {
        setManualShipments(items);
        setManualReady(true);
      }
    }).catch((reason: unknown) => {
      if (active) setManualError(
        reason instanceof Error ? reason.message : "No se pudieron cargar los CB guardados."
      );
    });
    return () => { active = false; };
  }, []);

  async function loadRequest(id: string): Promise<Record<string, unknown>> {
    const response = await fetch(
      `/api/cargobase/requests/${encodeURIComponent(id)}`
    );
    const json: unknown = await response.json().catch(() => ({}));

    if (!response.ok) {
      const detail =
        json && typeof json === "object" && "detail" in json
          ? String(json.detail)
          : "No se pudo consultar la solicitud.";
      throw new Error(httpError(response.status, detail, "esta solicitud"));
    }

    if (!json || typeof json !== "object" || Array.isArray(json)) {
      throw new Error("Cargobase devolvió una respuesta inválida.");
    }

    return json as Record<string, unknown>;
  }

  async function loadQuotes(id: string): Promise<Quote[]> {
    const response = await fetch(
      `/api/cargobase/quotes?shipment=${encodeURIComponent(id)}`
    );
    const json: unknown = await response.json().catch(() => ({}));

    if (!response.ok) {
      const message =
        json && typeof json === "object" && "message" in json
          ? String(json.message)
          : "No se pudieron consultar las quotes.";
      throw new Error(httpError(response.status, message, "las quotes"));
    }

    if (!json || typeof json !== "object" || Array.isArray(json)) return [];
    const quoteList = (json as QuotesResponse).quotes;
    return Array.isArray(quoteList) ? quoteList : [];
  }

  async function search(valueInput: string) {
    const value = valueInput.trim().toUpperCase();

    setError("");
    setPdfError("");
    setNotice("")
    setQuotesError("");
    setResult(null);
    setQuotes([]);
    setSelectedQuote(null);
    setSearched(false);

    if (!CB_NUMBER.test(value)) {
      setError(
        "Ingresa un CB number válido (S seguido de 9 dígitos, ej. S136951885)."
      );
      return;
    }

    setRequestId(value);
    setSearchedId(value);
    setLoading(true);

    const [requestResult, quotesResult] = await Promise.allSettled([
      loadRequest(value),
      loadQuotes(value),
    ]);

    if (requestResult.status === "fulfilled") {
      setResult(requestResult.value);
    } else {
      setError(
        requestResult.reason instanceof Error
          ? requestResult.reason.message
          : "Error de red al consultar Cargobase."
      );
    }

    if (quotesResult.status === "fulfilled") {
      const loadedQuotes = quotesResult.value;
      setQuotes(loadedQuotes);
      const specialQuotes = loadedQuotes.filter(isManualQuote);
      if (specialQuotes.length === 1) {
        setSelectedQuote(specialQuotes[0].quote_reference);
      }
    } else {
      setQuotesError(
        quotesResult.reason instanceof Error
          ? quotesResult.reason.message
          : "Error de red al consultar las quotes."
      );
    }

    setSearched(true);
    setLoading(false);
  }

  async function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await search(requestId);
  }

  const specialQuotes = quotes.filter(isManualQuote);
  const selectedSpecialQuote = specialQuotes.find(
    (quote) => quote.quote_reference === selectedQuote
  );
  const specialQuote = selectedSpecialQuote ?? (
    specialQuotes.length === 1 ? specialQuotes[0] : undefined
  );
  const hasSpecialQuote = specialQuotes.length > 0;
  const savedManual = manualShipments.find((shipment) => shipment.cb_number === searchedId);

  async function saveManualShipment(quote = specialQuote) {
    if (!quote || !isManualQuote(quote) || !result) return;
    setManualBusy(true);
    setManualError("");
    setManualNotice("");
    try {
      const response = await fetch("/api/cargobase/manual-shipments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cb_number: searchedId,
          quote_reference: quote.quote_reference,
          freight: quote.freight ?? "",
          quote_title: quote.quote_title ?? "",
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo guardar el CB.");
      await loadManualShipments();
      setManualNotice("CB guardado sin carrier. Podrás adjuntar la prueba de entrega.");
    } catch (reason) {
      setManualError(reason instanceof Error ? reason.message : "No se pudo guardar el CB.");
    } finally {
      setManualBusy(false);
    }
  }

  async function uploadProof(shipment: ManualShipment, file: File) {
    setManualBusy(true);
    setManualError("");
    setManualNotice("");
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error("La prueba debe pesar máximo 5 MB.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      const response = await fetch(`/api/cargobase/manual-shipments/${shipment.id}/proof`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: file.name, content: btoa(binary) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo guardar la prueba de entrega.");
      await loadManualShipments();
      setManualNotice(`Prueba de entrega guardada para ${shipment.cb_number}.`);
    } catch (reason) {
      setManualError(reason instanceof Error ? reason.message : "No se pudo guardar la prueba.");
    } finally {
      setManualBusy(false);
    }
  }

  const sheet = useMemo(
    () => (result ? buildSheet(result) : null),
    [result]
  );

  async function onDownload() {
    if (!sheet) return;

    setDownloading(true);
    setPdfError("");

    try {
      await downloadSheetPdf(sheet);
    } catch {
      setPdfError("No se pudo generar el PDF. Inténtalo de nuevo.");
    } finally {
      setDownloading(false);
    }
  }

  const availability = useMemo(
    () => (result ? carrierAvailability(result, searchedId) : null),
    [result, searchedId]
  );

  async function onCreateShipment(carrier: (typeof CARRIER_ACTIONS)[number]) {
    setManualBusy(true);
    setManualError("");
    try {
      const current = await fetchManualShipments();
      setManualShipments(current);
      if (current.some((shipment) => shipment.cb_number === searchedId)) {
        setManualNotice("Este CB ya fue guardado sin carrier.");
        return;
      }
    } catch (reason) {
      setManualReady(false);
      setManualError(
        reason instanceof Error ? reason.message : "No se pudo verificar el CB guardado."
      );
      return;
    } finally {
      setManualBusy(false);
    }

    if (carrier.id === "skydropx") {
      if (result) {
        try {
          sessionStorage.setItem(
            SKYDROPX_PREFILL_KEY,
            JSON.stringify(skydropxPrefillFromCargobase(result))
          );
        } catch {
          // sin prellenado si el navegador bloquea sessionStorage
        }
      }
      router.push("/solicitar-cotizacion");
      return;
    }

    if (carrier.id === "fedex") {
      router.push(
        `/rastreo/cargobase/${encodeURIComponent(searchedId)}/fedex`
      );
      return;
    }

    setNotice(`"${carrier.label}" estará disponible próximamente.`);
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <TrackingHeader
        logoSrc="/images/cargobase.svg"
        logoAlt="Cargobase"
        accentGradient="from-[#C1374A] via-[#C1374A] to-[#5B6F99]"
        eyebrow="Solicitudes y cotizaciones"
        title="Solicitud y quotes"
        description="Consulta el detalle de la solicitud y las quotes por CB number."
        inputLabel="CB number"
        placeholder="Ej. S136951885"
        helperText="Formato: la letra S seguida de 9 dígitos."
        buttonLabel="Buscar"
        inputId="cargobase-request"
        maxLength={10}
        uppercase
        value={requestId}
        onChange={setRequestId}
        onSubmit={onSearch}
        loading={loading || manualBusy}
      />

      {error && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
          {error}
        </p>
      )}
      {manualError && <p role="alert" className="text-sm text-rose-700">{manualError}</p>}
      {manualNotice && <p role="status" className="text-sm text-emerald-700">{manualNotice}</p>}
      <article className={card}>
        <h2 className="font-semibold">CB guardados sin carrier</h2>
        {!manualReady ? <p className={muted}>No se pudo cargar la lista o sigue cargando.</p> :
          manualShipments.length === 0 ? <p className={muted}>No hay CB guardados.</p> :
          <div className="mt-3 space-y-3">
            {manualShipments.map((shipment) => (
              <div key={shipment.id} className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-3">
                <button type="button" disabled={loading || manualBusy} className="font-semibold underline disabled:opacity-40" onClick={() => void search(shipment.cb_number)}>
                  {shipment.cb_number}
                </button>
                <span className={muted}>Quote: {shipment.quote_reference}</span>
                {shipment.proof_name && (
                  <a className="text-sm underline" href={`/api/cargobase/manual-shipments/${shipment.id}/proof`}>
                    Descargar prueba: {shipment.proof_name}
                  </a>
                )}
                <label className="text-sm">
                  {shipment.proof_name ? "Reemplazar prueba (PDF, PNG o JPEG; máx. 5 MB)" : "Adjuntar prueba (PDF, PNG o JPEG; máx. 5 MB)"}
                  <input type="file" accept=".pdf,.png,.jpg,.jpeg" disabled={manualBusy}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void uploadProof(shipment, file);
                      event.target.value = "";
                    }} />
                </label>
              </div>
            ))}
          </div>}
      </article>

      {/* Quotes: solo pantalla, no se incluye en el PDF */}
      {searched && (
        <article className={card}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Quotes ({quotes.length})</h2>
            <span className={muted}>{searchedId}</span>
          </div>
          {hasSpecialQuote && !savedManual && (
            <p role="status" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
              Quote OBC / Hand Carry detectada. No se generará una guía de carrier.
              Usa «Guardar CB sin carrier» en la fila correspondiente; solo quedará
              disponible la descarga del PDF.
            </p>
          )}

          {quotesError ? (
            <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
              {quotesError}
            </p>
          ) : quotes.length === 0 ? (
            <p className="rounded-xl border border-slate-100 p-4 text-sm text-slate-600 dark:border-white/10 dark:text-white/70">
              Este CB number todavía no tiene quotes.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className={muted}>
                  <tr>
                    <th className="py-2 pr-3">Quote</th>
                    <th className="py-2 pr-3">Freight</th>
                    <th className="py-2 pr-3">Quote title</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {quotes.map((quote) => {
                    const selected =
                      selectedQuote === quote.quote_reference;

                    return (
                      <tr
                        key={quote.quote_reference}
                        className={`border-t border-slate-100 align-middle dark:border-white/10 ${
                          selected
                            ? "bg-rose-50/60 dark:bg-white/[0.06]"
                            : ""
                        }`}
                      >
                        <td className="py-2 pr-3 font-medium">
                          {val(quote.quote_reference)}
                        </td>
                        <td className="py-2 pr-3">{val(quote.freight)}</td>
                        <td className="py-2 pr-3">
                          {val(quote.quote_title)}
                        </td>
                        <td className="py-2 pr-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusClass(
                              quote.status
                            )}`}
                          >
                            {val(quote.status)}
                          </span>
                        </td>
                        <td className="py-2 text-right">
                          {isManualQuote(quote) ? savedManual ? (
                            <span className="text-xs font-semibold text-emerald-700">CB guardado</span>
                          ) : (
                            <button
                              type="button"
                              disabled={!manualReady || manualBusy}
                              onClick={() => void saveManualShipment(quote)}
                              className="h-8 rounded-lg bg-[#C1374A] px-3 text-xs font-semibold text-white disabled:opacity-50"
                            >
                              {manualBusy ? "Guardando..." : "Guardar CB sin carrier"}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedQuote(selected ? null : quote.quote_reference)
                              }
                              className={`h-8 rounded-lg px-3 text-xs font-semibold transition ${
                                selected
                                  ? "bg-[#C1374A] text-white"
                                  : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/20 dark:bg-white/10 dark:text-white"
                              }`}
                            >
                              {selected ? "Seleccionada" : "Seleccionar"}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </article>
      )}

      {sheet && (
        <>
          <SheetView sheet={sheet} />

          {pdfError && (
            <p
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
            >
              {pdfError}
            </p>
          )}

          {notice && (
            <p
              role="status"
              className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
            >
              {notice}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-3">
            {availability && (
              <p className="mr-auto self-center text-sm text-slate-600 dark:text-white/70">
                {availability.origin || "?"} → {availability.destination || "?"}:{" "}
                {savedManual
                  ? "CB guardado sin carrier; la creación de guías está desactivada."
                  : specialQuote
                    ? "Quote seleccionada para tratamiento sin carrier. Guarda el CB."
                    : availability.message}
              </p>
            )}
            {CARRIER_ACTIONS.map((carrier) => (
              <button
                key={carrier.id}
                type="button"
                disabled={!manualReady || manualBusy || Boolean(savedManual) || hasSpecialQuote || !availability?.[carrier.id as "fedex" | "dhl" | "skydropx"]}
                onClick={() => void onCreateShipment(carrier)}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/20 dark:bg-white/10 dark:text-white"
              >
                <Send className="h-4 w-4" />
                {carrier.label}
              </button>
            ))}

            {savedManual && <p className="self-center text-sm">CB guardado sin carrier.</p>}
            <button
              type="button"
              onClick={onDownload}
              disabled={downloading}
              className="inline-flex items-center gap-2 rounded-xl bg-[#C1374A] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#a52f40] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Download className="h-4 w-4" />
              {downloading ? "Generando PDF..." : "Descargar PDF"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}