"use client";

import { useEffect, useState } from "react";
import type { FedexPackage, FedexParty } from "@/lib/cargobase/fedex";
import type { FedexPreferences } from "./FedexNotificationPreferences";

export type ShipmentTemplate = {
  id: number;
  cb_number: string;
  created_at: string;
  sender: FedexParty;
  recipient: FedexParty;
  packages: Omit<FedexPackage, "customs_items">[];
  preferences: FedexPreferences | null;
  preferences_source: "snapshot" | "saved" | null;
};
type SavedAddress = { id: number; label: string; party: FedexParty };

function senderKey(party: FedexParty) {
  return [
    party.company_name, ...party.street_lines, party.city, party.state,
    party.postal_code, party.country_code,
  ].map((part) => part.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase()).join("\0");
}

function partyText(party: FedexParty) {
  return [
    party.company_name, party.person_name, party.phone_number, party.email_address,
    ...party.street_lines, party.city, party.state, party.postal_code, party.country_code,
  ].filter(Boolean).join(" · ");
}

export default function FedexShipmentTemplates({ onApply }: {
  onApply: (template: ShipmentTemplate) => void;
}) {
  const [templates, setTemplates] = useState<ShipmentTemplate[]>([]);
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [selected, setSelected] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [addressError, setAddressError] = useState("");
  useEffect(() => {
    let active = true;
    fetch("/api/fedex/shipment-templates", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.templates)) {
          throw new Error(data.detail || "No se pudieron cargar las plantillas.");
        }
        if (active) setTemplates(data.templates);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Error al cargar plantillas.");
      });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    const load = () => fetch("/api/fedex/addresses", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.addresses)) {
          throw new Error(data.detail || "No se pudieron cargar las direcciones.");
        }
        if (active) { setAddresses(data.addresses); setAddressError(""); }
      })
      .catch((reason: unknown) => {
        if (active) setAddressError(reason instanceof Error ? reason.message : "Error al cargar direcciones.");
      });
    void load();
    window.addEventListener("fedex-addresses-updated", load);
    return () => { active = false; window.removeEventListener("fedex-addresses-updated", load); };
  }, []);

  const filtered = templates.filter((item) =>
    partyText(item.sender).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  );
  const current = templates.find((item) => String(item.id) === selected);
  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/15 dark:bg-white/[0.06]">
      <h2 className="text-lg font-semibold">Plantilla de envío FedEx</h2>
      <p className="text-sm">Último envío creado por remitente y dirección. Revisa antes de reemplazar los datos de este CB.</p>
      <button type="button" onClick={() => setSearchOpen(!searchOpen)}
        className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">
        Buscar en libro de direcciones
      </button>
      {searchOpen && (
        <div className="space-y-2">
          <label className="block text-sm">Buscar remitente o dirección
            <input value={query} onChange={(event) => setQuery(event.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-slate-900" />
          </label>
          <p className="text-sm">Direcciones guardadas por la empresa:</p>
          {addressError && <p role="alert" className="text-sm text-rose-700">{addressError}</p>}
          {addresses.filter((address) =>
            `${address.label} ${partyText(address.party)}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
          ).map((address) => {
            const last = templates.find((item) => senderKey(item.sender) === senderKey(address.party));
            return (
              <div key={address.id} className="rounded-lg border border-slate-200 p-2 text-sm">
                <p><strong>{address.label}</strong> · {partyText(address.party)}</p>
                {last ? (
                  <button type="button" onClick={() => { setSelected(String(last.id)); setQuery(""); }}
                    className="font-semibold text-[#C1374A] underline">
                    Ver último envío {last.cb_number}
                  </button>
                ) : <p>No hay envío creado para esta dirección como remitente.</p>}
              </div>
            );
          })}
        </div>
      )}
      <label className="block text-sm">Select Shipment Template
        <select value={selected} onChange={(event) => setSelected(event.target.value)}
          className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-slate-900">
          <option value="">Selecciona un envío anterior...</option>
          {filtered.map((item) => (
            <option key={item.id} value={item.id}>
              {item.sender.company_name} · {item.sender.street_lines.join(", ")} · {item.sender.city} · {item.sender.country_code} · {item.cb_number}
            </option>
          ))}
        </select>
      </label>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {!error && filtered.length === 0 && <p className="text-sm">No hay envíos creados que coincidan.</p>}
      {current && (
        <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-slate-900">
          <p className="font-semibold">Vista previa · {current.cb_number} · {new Date(current.created_at).toLocaleDateString("es-MX")}</p>
          <p><strong>Remitente:</strong> {partyText(current.sender)}</p>
          <p><strong>Destinatario:</strong> {partyText(current.recipient)}</p>
          {current.packages.map((pkg, index) => (
            <p key={index}><strong>Paquete {index + 1}:</strong> {pkg.quantity} × {pkg.weight} {pkg.weight_units}, {pkg.length} × {pkg.width} × {pkg.height} {pkg.dimension_units}</p>
          ))}
          {current.preferences_source === "saved" && (
            <p>Estas son las preferencias guardadas actualmente para el CB anterior; podrían haber cambiado después de crear la guía.</p>
          )}
          {current.preferences ? Object.entries(current.preferences).map(([group, pref]) => (
            <p key={group}><strong>{group}:</strong> {pref.email || "sin correo"} · {[
              pref.created && "creado", pref.received && "recibido",
              pref.delivery_estimate && "estimados", pref.delivered && "entregado",
            ].filter(Boolean).join(", ") || "sin avisos"}</p>
          )) : <p>No se guardó una copia de las preferencias de correo de este envío; se conservan las del CB actual.</p>}
          <p>La fecha, servicio, factura, mercancías y cuentas de pago no se copian. Revisa la ruta y los datos antes de crear la guía.</p>
          <button type="button" onClick={() => onApply(current)}
            className="rounded-lg bg-[#C1374A] px-4 py-2 font-semibold text-white">
            Aplicar al CB actual
          </button>
        </div>
      )}
    </section>
  );
}
