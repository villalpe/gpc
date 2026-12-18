"use client";

import { useEffect, useState } from "react";
import type { FedexCommodity } from "@/lib/cargobase/fedex";
import { rateValidationErrors } from "@/lib/cargobase/fedex-rate-errors";

type Template = { id: number; name: string; commodity: FedexCommodity };

export default function FedexCommodityTemplates({ commodity, onApply }: {
  commodity: FedexCommodity;
  onApply: (commodity: FedexCommodity) => void;
}) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [name, setName] = useState("");
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const load = () => fetch("/api/fedex/commodity-templates", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.templates)) {
          throw new Error(data.detail || "No se pudieron cargar las mercancías guardadas.");
        }
        if (active) setTemplates(data.templates);
      })
      .catch((error: unknown) => {
        if (active) setMessage(error instanceof Error ? error.message : "Error al cargar mercancías.");
      });
    void load();
    window.addEventListener("fedex-commodities-updated", load);
    return () => { active = false; window.removeEventListener("fedex-commodities-updated", load); };
  }, []);

  async function save() {
    if (!name.trim()) { setMessage("Escribe un nombre para la plantilla."); return; }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/fedex/commodity-templates", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, commodity }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(rateValidationErrors(data).join(" ") || "No se pudo guardar.");
      setName("");
      setMessage("Mercancía guardada para la empresa.");
      window.dispatchEvent(new Event("fedex-commodities-updated"));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se pudo guardar la mercancía.");
    } finally { setBusy(false); }
  }
  const template = templates.find((item) => String(item.id) === selected);
  return (
    <div className="mt-4 space-y-2 border-t border-slate-200 pt-3 text-sm">
      <label className="block">Commodity Item Template
        <select value={selected} onChange={(event) => setSelected(event.target.value)}
          className="ml-2 rounded-lg border border-slate-300 bg-white p-2 text-slate-900">
          <option value="">Selecciona...</option>
          {templates.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      {template && (
        <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-slate-900">
          <p>{template.commodity.description} · HS {template.commodity.hs_code} · origen {template.commodity.origin_country}</p>
          <p>{template.commodity.quantity} unidades · {template.commodity.weight} {template.commodity.weight_units} · valor {template.commodity.customs_value} {template.commodity.customs_currency}</p>
          <p>Revisa y actualiza estos datos para el envío y su factura.</p>
          <button type="button" onClick={() => onApply({
            ...template.commodity,
            quantity: String(template.commodity.quantity),
            weight: String(template.commodity.weight),
            unit_price: String(template.commodity.unit_price),
            customs_value: String(template.commodity.customs_value),
          })}
            className="rounded-lg border border-slate-400 px-3 py-1 font-semibold">Aplicar mercancía</button>
        </div>
      )}
      <label>Nombre para guardar
        <input value={name} onChange={(event) => setName(event.target.value)} maxLength={120}
          className="ml-2 rounded-lg border border-slate-300 bg-white p-2 text-slate-900" />
      </label>{" "}
      <button type="button" onClick={save} disabled={busy}
        className="rounded-lg border border-slate-300 px-3 py-2 font-semibold disabled:opacity-50">
        {busy ? "Guardando..." : "Guardar mercancía"}
      </button>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
