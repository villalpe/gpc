import type { FedexParty } from "./fedex";

export function normalizeFedexAddress(party: FedexParty): FedexParty {
  return {
    ...party,
    street_lines: party.street_lines.map((line) => line.trim()).filter(Boolean),
  };
}

export function fedexAddressErrors(party: FedexParty): string[] {
  const errors = party.street_lines.flatMap((line, index) =>
    Array.from(line.trim()).length > 100
      ? [`La línea ${index + 1} supera los 100 caracteres.`]
      : []
  );
  if (normalizeFedexAddress(party).street_lines.length > 3) {
    errors.push("Usa como máximo 3 líneas de dirección.");
  }
  return errors;
}
