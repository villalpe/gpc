export function isManualQuote(quote: { freight: string; quote_title: string } | undefined): boolean {
  if (!quote) return false;
  const normalize = (value: string) =>
    typeof value === "string" ? value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase() : "";
  return normalize(quote.freight).includes("on board courier (obc)") ||
    normalize(quote.quote_title).includes("hand carry & ground expedite");
}
