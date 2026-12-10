"use client";

import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";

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

type Preview = {
  thread_id: string;
  subject: string;
  to: string[];
  cc: string[];
  body: string;
  attachments: string[];
  existing_reply: { status: string } | null;
};

type Thread = { id: string; messages: Message[] };
type Shipment = { id: number; cb_number: string };

export default function GmailConversationSearch({
  shipment,
  onClose,
  autoSearch = true,
}: {
  shipment: Shipment;
  onClose?: () => void;
  autoSearch?: boolean;
}) {
  const [connected, setConnected] = useState(false);
  const [canSend, setCanSend] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [removed, setRemoved] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [email, setEmail] = useState("");
  const [loadingConnection, setLoadingConnection] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [searching, setSearching] = useState(false);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [needsReconnect, setNeedsReconnect] = useState(false);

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
        setCanSend(Boolean(data.can_send));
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
      const response = await fetch("/api/gmail/oauth/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ return_to: window.location.pathname }),
      });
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

  const search = useCallback(async () => {
    setSearching(true);
    setError("");
    setNotice("");
    setThreads([]);
    setSelectedMessage(null);
    setPreview(null);
    setHasSearched(true);
    setNeedsReconnect(false);
    try {
      const response = await fetch(
        `/api/gmail/search?cb_number=${encodeURIComponent(shipment.cb_number)}`,
        { cache: "no-store" }
      );
      const data = await response.json();
      if (response.status === 409 && /vuelve a conectar/i.test(String(data.detail))) {
        setNeedsReconnect(true);
      }
      if (!response.ok) throw new Error(data.detail || "No se pudo buscar el CB en Gmail.");
      setThreads(Array.isArray(data.threads) ? data.threads : []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo buscar el CB en Gmail.");
    } finally {
      setSearching(false);
    }
  }, [shipment.cb_number]);

  useEffect(() => {
    if (!connected || !autoSearch || hasSearched) return;
    let active = true;
    queueMicrotask(() => {
      if (active) void search();
    });
    return () => { active = false; };
  }, [autoSearch, connected, hasSearched, search]);

  async function selectMessage(message: Message) {
    setSelectedMessage(message);
    setPreview(null);
    setRemoved([]);
    setError("");
    setNotice("");
    if (!canSend) return;
    setLoadingPreview(true);
    try {
      const response = await fetch(
        `/api/gmail/reply/preview?cb_number=${encodeURIComponent(shipment.cb_number)}` +
          `&message_id=${encodeURIComponent(message.id)}`,
        { cache: "no-store" }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo preparar la respuesta.");
      setPreview(data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo preparar la respuesta.");
    } finally {
      setLoadingPreview(false);
    }
  }

  async function sendReply() {
    if (!selectedMessage || !preview) return;
    const to = preview.to.filter((address) => !removed.includes(address));
    const cc = preview.cc.filter((address) => !removed.includes(address));
    if (to.length === 0) {
      setError("Debe quedar al menos un destinatario en Para.");
      return;
    }
    const confirmed = window.confirm(
      `Se enviará un correo real dentro de la conversación.\n\nPara: ${to.join(", ")}\n` +
        `CC: ${cc.join(", ") || "—"}\n\n¿Enviar la guía y etiquetas?`
    );
    if (!confirmed) return;
    setSending(true);
    setError("");
    try {
      const response = await fetch("/api/gmail/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cb_number: shipment.cb_number,
          message_id: selectedMessage.id,
          to,
          cc,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo enviar la respuesta.");
      setNotice("Respuesta enviada dentro de la conversación de Gmail.");
      setPreview({ ...preview, existing_reply: { status: "sent" } });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo enviar la respuesta.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-slate-300 bg-white p-4 shadow-md dark:border-white/15 dark:bg-white/[0.06] sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold">Conversaciones de Gmail · {shipment.cb_number}</h3>
          <p className="text-sm text-slate-600 dark:text-white/70">
            Busca el CB en el asunto y responde dentro de la conversación con la guía y las etiquetas.
            El correo se envía desde tu Gmail solo después de que confirmes los destinatarios.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {connected && (
            <span className="hidden text-sm sm:inline">Conectado: <strong>{email}</strong></span>
          )}
          {connected && !canSend ? (
            <button type="button" onClick={() => void connect()} disabled={connecting}
              className="rounded-lg border border-[#C1374A] px-3 py-2 text-xs font-semibold text-[#C1374A] disabled:opacity-50">
              {connecting ? "Abriendo Google..." : "Autorizar envío"}
            </button>
          ) : !connected && (
            <button type="button" onClick={() => void connect()}
              disabled={loadingConnection || connecting}
              className="rounded-xl bg-[#C1374A] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {connecting ? "Abriendo Google..." : "Conectar mi Gmail"}
            </button>
          )}
          {connected && needsReconnect && (
            <button type="button" onClick={() => void connect()} disabled={connecting}
              className="rounded-xl bg-[#C1374A] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {connecting ? "Abriendo Google..." : "Reconectar Gmail"}
            </button>
          )}
          {connected && (
            <button type="button" onClick={() => void search()} disabled={searching}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold disabled:opacity-50 dark:border-white/20">
              {searching ? "Buscando..." : "Buscar de nuevo"}
            </button>
          )}
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Cerrar conversaciones de Gmail"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-white/10 dark:hover:text-white">
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>

      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {connected && !hasSearched && !searching && (
        <p className="text-sm">Presiona “Buscar de nuevo” para consultar el hilo del CB.</p>
      )}
      {hasSearched && !searching && threads.length === 0 && !error && (
        <p className="text-sm">No se encontraron conversaciones con {shipment.cb_number} en el asunto.</p>
      )}

      {threads.map((thread) => (
        <article key={thread.id} className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-white/15">
          <h4 className="font-semibold">Conversación ({thread.messages.length} mensaje(s))</h4>
          {thread.messages.map((message) => (
            <label key={message.id} className="block cursor-pointer rounded-lg border border-slate-200 p-3 text-sm dark:border-white/10">
              <span className="flex items-start gap-2">
                <input type="radio" name={`gmail-message-${shipment.id}`}
                  checked={selectedMessage?.id === message.id}
                  onChange={() => void selectMessage(message)} />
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

      {selectedMessage && !canSend && (
        <div role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Tu conexión solo permite leer. Usa “Autorizar envío” para poder responder en la conversación.
        </div>
      )}

      {selectedMessage && canSend && loadingPreview && (
        <p className="text-sm">Preparando respuesta...</p>
      )}

      {selectedMessage && preview && (
        <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-950 dark:border-sky-400/30 dark:bg-sky-500/10 dark:text-sky-100">
          <h4 className="font-semibold">Respuesta: {preview.subject}</h4>
          {preview.existing_reply && (
            <p role="alert" className="rounded-lg bg-amber-100 p-2 text-amber-900">
              {preview.existing_reply.status === "sent"
                ? "Ya se envió una respuesta para esta guía."
                : "Hay una respuesta pendiente de verificar en Gmail (revisa Enviados)."}
            </p>
          )}
          {([["Para", preview.to], ["CC", preview.cc]] as const).map(([label, list]) => (
            <div key={label}>
              <strong>{label}:</strong>
              {list.length === 0 && " —"}
              <ul className="mt-1 flex flex-wrap gap-2">
                {list.map((address) => {
                  const isRemoved = removed.includes(address);
                  return (
                    <li key={address} className={`flex items-center gap-2 rounded-full border px-3 py-1 ${isRemoved ? "line-through opacity-50" : ""}`}>
                      {address}
                      <button type="button" aria-label={`${isRemoved ? "Restaurar" : "Quitar"} ${address}`}
                        onClick={() => setRemoved((current) => isRemoved
                          ? current.filter((item) => item !== address)
                          : [...current, address])}
                        className="font-bold">
                        {isRemoved ? "+" : "×"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <pre className="whitespace-pre-wrap rounded-lg bg-white/70 p-3 font-sans dark:bg-white/10">{preview.body}</pre>
          <p>Adjuntos: {preview.attachments.join(", ")}</p>
          <button type="button" onClick={() => void sendReply()}
            disabled={sending || Boolean(preview.existing_reply)}
            className="rounded-xl bg-[#C1374A] px-4 py-2 font-semibold text-white disabled:opacity-50">
            {sending ? "Enviando..." : "Enviar respuesta en la conversación"}
          </button>
        </div>
      )}
    </section>
  );
}
