export function isManualQuote(quote: { freight: string; quote_title: string } | undefined): boolean {
  return Boolean(quote && (
    quote.freight?.trim().toLowerCase() === "on board courier (obc)" ||
    quote.quote_title?.trim().toLowerCase() === "hand carry & ground expedite"
  ));
}
