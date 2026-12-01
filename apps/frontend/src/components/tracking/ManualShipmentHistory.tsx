"use client";

import { useState } from "react";

export type ManualShipment = {
  id: number;
  cb_number: string;
  quote_reference: string;
  freight: string;
  quote_title: string;
  origin_country: string;
  destination_country: string;
  proof_name: string;
  proof_uploaded_at: string | null;
};

export default function ManualShipmentHistory({
  shipments, onUpdate,
}: {
  shipments: ManualShipment[];
  onUpdate: (shipment: ManualShipment) => void;
}) {
  const [busy, setBusy] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function uploadProof(shipment: ManualShipment, file: File) {
    if (shipment.proof_name && !window.confirm("¿Reemplazar la prueba de entrega existente?")) return;
    setBusy(shipment.id);
    setError("");
    setMessage("");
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
      onUpdate(data as ManualShipment);
      setMessage(`Prueba de entrega guardada para ${shipment.cb_number}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo guardar la prueba.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-slate-300 bg-white p-4 shadow-md dark:border-white/15 dark:bg-white/[0.06] sm:p-6">
      <h2 className="text-xl font-bold">CB sin carrier — OBC / Hand Carry</h2>
      {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {shipments.length === 0 ? <p className="text-sm">No hay CB sin carrier en esta sección.</p> :
        <div className="space-y-3">
          {shipments.map((shipment) => (
            <div key={shipment.id} className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-3">
              <strong>{shipment.cb_number}</strong>
              <span className="text-sm">Quote: {shipment.quote_reference}</span>
              <span className="text-sm">{shipment.origin_country || "?"} → {shipment.destination_country || "?"}</span>
              {shipment.proof_name && (
                <a className="text-sm underline" href={`/api/cargobase/manual-shipments/${shipment.id}/proof`}>
                  Descargar POD: {shipment.proof_name}
                </a>
              )}
              <label className="text-sm">
                {shipment.proof_name ? "Reemplazar POD" : "Adjuntar POD"} (PDF, PNG o JPEG; máx. 5 MB)
                <input type="file" accept=".pdf,.png,.jpg,.jpeg" disabled={busy !== null}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void uploadProof(shipment, file);
                    event.target.value = "";
                  }} />
              </label>
            </div>
          ))}
        </div>}
    </section>
  );
}
