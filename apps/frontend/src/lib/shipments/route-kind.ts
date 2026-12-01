export type RouteKind = "national" | "international" | "unknown";

export function routeKind(origin?: string | null, destination?: string | null): RouteKind {
  const from = (origin ?? "").trim().toUpperCase();
  const to = (destination ?? "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(from) || !/^[A-Z]{2}$/.test(to)) return "unknown";
  return from === to ? "national" : "international";
}
