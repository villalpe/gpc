"use client";

import { useEffect, useState } from "react";

type Message = {
  id: string;
  thread_id: string;
  subject: string;
  from: string;
  to: string;
  cc: string;
  date: string;
  message_id: string;
  snippet: string;
};

type Thread = { id: string; messages: Message[] };
type Shipment = { id: number; cb_number: string };

export default function GmailConversationSearch({ shipments }: { shipments: Shipment[] }) {
  const [connected, setConnected] = useState(false);
  const [email, setEmail] = useState("");
  const [loadingConnection, setLoadingConnection] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [selectedShipment, setSelectedShipment] = useState<Shipment | null>(null);
  const [searching, setSearching] = useState(false);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    const url = new URL(window.location.href);
    const callbackConnected = url.searchParams.get("gmail_connected") === "1";
    const callbackError = url.searchParams.get("gmail_error");
    let oauthWasPending = false;
    try {
      oauthWasPending = sessionStorage.getItem("gmail_oauth_pending") === "1";
      sessionStorage.removeItem("gmail_oauth_pending");
    } catch {
      oauthWasPending = false;
    }
    fetch("/api/gmail/connection", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.detail || "No se pudo consultar la conexión Gmail.");
        }
        return data;
      })
      .then((data) => {
        if (!active) return;
        setConnected(Boolean(data.connected));
        setEmail(typeof data.email_address === "string" ? data.email_address : "");
        if (callbackConnected && data.connected) {
          setNotice("Cuenta Gmail conectada para esta empresa y tu usuario.");
        } else if (callbackConnected && !data.connected) {
          setError(
            "Google autorizó la cuenta, pero GPC no guardó la conexión. " +
            "Confirma que aplicaste `python manage.py migrate` y revisa el log del backend."
          );
        } else if (callbackError) {
          setError(
            callbackError === "authorization_denied"
              ? "Se canceló la autorización de Gmail."
              : "Google regresó un error de autorización. Revisa la configuración OAuth del backend."
          );
        } else if (oauthWasPending) {
          setError(
            "La autorización regresó sin completar el callback de GPC. " +
            "Verifica que la URL de retorno registrada sea exactamente " +
            "http://localhost:3000/api/gmail/oauth/callback."
          );
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setError(
            reason instanceof Error
              ? reason.message
              : "No se pudo consultar la conexión Gmail."
          );
        }
      })
      .finally(() => {
        if (active) setLoadingConnection(false);
      });
    if (url.searchParams.has("gmail_connected")) {
      url.searchParams.delete("gmail_connected");
      window.history.replaceState({}, "", url);
    }
    if (url.searchParams.has("gmail_error")) {
      url.searchParams.delete("gmail_error");
      window.history.replaceState({}, "", url);
    }
    return () => { active = false; };
  }, []);

  async function connect() {
    setConnecting(true);
    setError("");
    try {
      const response = await fetch("/api/gmail/oauth/start", { method: "POST" });
      const data = await response.json();
      if (!response.ok || typeof data.authorization_url !== "string") {
        throw new Error(data.detail || "No se pudo iniciar la autorización de Gmail.");
      }
      try {
        sessionStorage.setItem("gmail_oauth_pending", "1");
      } catch {
        throw new Error("No se pudo preparar la sesión de autorización. Permite almacenamiento local e inténtalo de nuevo.");
      }
      window.location.assign(data.authorization_url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo iniciar la autorización.");
      setConnecting(false);
    }
  }

  async function search(shipment: Shipment) {
    setSelectedShipment(shipment);
    setSearching(true);
    setError("");
    setNotice("");
    setThreads([]);
    setSelectedMessage(null);
    try {
      const response = await fetch(
        `/api/gmail/search?cb_number=${encodeURIComponent(shipment.cb_number)}`,
        { cache: "no-store" }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo buscar el CB en Gmail.");
      setThreads(Array.isArray(data.threads) ? data.threads : []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo buscar el CB en Gmail.");
    } finally {
      setSearching(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-slate-300 bg-white p-4 shadow-md dark:border-white/15 dark:bg-white/[0.06] sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold">Buscar conversación en Gmail</h3>
          <p className="text-sm text-slate-600 dark:text-white/70">
            Búsqueda de solo lectura por CB en el asunto. Esta prueba no envía ni modifica correos.
          </p>
        </div>
        {connected ? (
          <span className="text-sm">Conectado: <strong>{email}</strong></span>
        ) : (
          <button type="button" onClick={() => void connect()}
            disabled={loadingConnection || connecting}
            className="rounded-xl bg-[#C1374A] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {connecting ? "Abriendo Google..." : "Conectar mi Gmail"}
          </button>
        )}
      </div>

      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      {connected && shipments.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {shipments.map((shipment) => (
            <button type="button" key={shipment.id} disabled={searching}
              onClick={() => void search(shipment)}
              className={`rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50 ${
                selectedShipment?.id === shipment.id
                  ? "border-[#C1374A] bg-rose-50 text-[#C1374A]"
                  : "border-slate-300 dark:border-white/20"
              }`}>
              {searching && selectedShipment?.id === shipment.id ? "Buscando..." : `Buscar ${shipment.cb_number}`}
            </button>
          ))}
        </div>
      )}

      {selectedShipment && !searching && threads.length === 0 && !error && (
        <p className="text-sm">No se encontraron conversaciones con {selectedShipment.cb_number} en el asunto.</p>
      )}

      {threads.map((thread) => (
        <article key={thread.id} className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-white/15">
          <h4 className="font-semibold">Conversación ({thread.messages.length} mensaje(s))</h4>
          {thread.messages.map((message) => (
            <label key={message.id} className="block cursor-pointer rounded-lg border border-slate-200 p-3 text-sm dark:border-white/10">
              <span className="flex items-start gap-2">
                <input type="radio" name={`gmail-message-${selectedShipment?.id}`}
                  checked={selectedMessage?.id === message.id}
                  onChange={() => setSelectedMessage(message)} />
                <span className="min-w-0">
                  <strong>{message.subject || "(sin asunto)"}</strong>
                  <span className="block text-xs text-slate-500">{message.date} · De: {message.from}</span>
                  <span className="mt-1 block text-xs">Para: {message.to || "—"} · CC: {message.cc || "—"}</span>
                  {message.snippet && <span className="mt-1 block text-xs text-slate-600 dark:text-white/60">{message.snippet}</span>}
                </span>
              </span>
            </label>
          ))}
        </article>
      ))}

      {selectedMessage && (
        <div role="status" className="rounded-lg bg-sky-50 p-3 text-sm text-sky-900 dark:bg-sky-500/10 dark:text-sky-100">
          Mensaje seleccionado para preparar la respuesta. Revisa Para y CC arriba.
          El envío de la respuesta con etiquetas aún no está habilitado.
        </div>
      )}
    </section>
  );
}
