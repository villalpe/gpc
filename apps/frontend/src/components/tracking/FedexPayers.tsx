"use client";

import { useEffect, useState } from "react";
import FedexRequired from "./FedexRequired";

type Payer = { id: number; label: string; last_four: string };

export default function FedexPayers({
  selected, onSelect, number, onNumberChange,
}: {
  selected: number | null;
  onSelect: (id: number | null) => void;
  number: string;
  onNumberChange: (value: string) => void;
}) {
  const [accounts, setAccounts] = useState<Payer[]>([]);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch("/api/fedex/payers");
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.accounts)) {
          throw new Error(data.detail || "No se pudieron cargar las cuentas.");
        }
        if (active) setAccounts(data.accounts);
      } catch (error) {
        if (active) setMessage(error instanceof Error ? error.message : "Error al cargar cuentas.");
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  async function save() {
    if (!name.trim() || !number.trim()) {
      setMessage("Escribe un nombre y una cuenta para guardarla.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/fedex/payers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: name.trim(), account_number: number.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "No se pudo guardar la cuenta.");
      setAccounts((current) => [data, ...current]);
      onNumberChange("");
      onSelect(data.id);
      setName("");
      setMessage("Cuenta guardada para los operadores autorizados de la empresa.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se pudo guardar la cuenta.");
    } finally {
      setBusy(false);
    }
  }

  const style = "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-white/20 dark:bg-slate-900 dark:text-white";
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">
        Cuenta FedEx del tercero<FedexRequired for="shipment" />
        <span className="mt-1 block text-xs font-normal">
          Selecciona una cuenta guardada o escribe una cuenta nueva.
        </span>
      </p>
      <label className="block text-sm">Cuenta de tercero guardada
        <select className={style} value={selected ?? ""} onChange={(event) => {
          onSelect(event.target.value ? Number(event.target.value) : null);
          onNumberChange("");
        }}>
          <option value="">Ingresar una cuenta nueva</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>{account.label} ••••{account.last_four}</option>
          ))}
        </select>
      </label>
      {!selected && <>
        <label className="block text-sm">Cuenta FedEx de tercero
          <input className={style} type="password" maxLength={30} value={number}
            onChange={(event) => onNumberChange(event.target.value)} required />
        </label>
        <label className="block text-sm">Nombre para guardar la cuenta
          <input className={style} maxLength={120} value={name}
            onChange={(event) => setName(event.target.value)} />
        </label>
        <button type="button" onClick={save} disabled={busy}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50">
          {busy ? "Guardando..." : "Guardar cuenta"}
        </button>
      </>}
      {message && <p role="status" className="text-sm">{message}</p>}
    </div>
  );
}
