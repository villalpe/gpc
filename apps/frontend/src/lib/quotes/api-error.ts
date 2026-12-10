const FIELD_LABELS: Record<string, string> = {
  origin: "Origen",
  destination: "Destino",
  parcels: "Paquete",
  country_code: "País",
  postal_code: "C.P.",
  state: "Estado",
  city: "Ciudad",
  area: "Colonia",
  length: "Largo",
  width: "Ancho",
  height: "Alto",
  weight: "Peso",
  declared_value: "Valor declarado",
};

function collect(value: unknown, path: string[], out: string[]) {
  if (out.length >= 3) return;
  if (typeof value === "string") {
    if (value.trim()) out.push(path.length ? `${path.join(" / ")}: ${value}` : value);
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => {
      const isObject = typeof item === "object" && item !== null;
      const itemPath =
        isObject && path.at(-1) === "Paquete" ? [...path.slice(0, -1), `Paquete ${index + 1}`] : path;
      collect(item, itemPath, out);
    });
  } else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) collect(item, [...path, FIELD_LABELS[key] ?? key], out);
  }
}

export function extractApiErrorMessage(raw: unknown, fallback: string) {
  if (!raw || typeof raw !== "object") return fallback;
  const data = raw as Record<string, unknown>;
  if (typeof data.message === "string" && data.message.trim()) return data.message;
  if (typeof data.detail === "string" && data.detail.trim()) return data.detail;
  const messages: string[] = [];
  collect(data, [], messages);
  return messages.length ? messages.join(" · ") : fallback;
}
