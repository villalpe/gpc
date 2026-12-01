import { describe, expect, it } from "vitest";
import { routeKind } from "./route-kind";

describe("shipment route classification", () => {
  it("classifies domestic routes independent of carrier", () => {
    expect(routeKind("US", "US")).toBe("national");
    expect(routeKind("mx", "MX")).toBe("national");
  });

  it("classifies cross-border routes", () => {
    expect(routeKind("US", "CA")).toBe("international");
    expect(routeKind("MX", "US")).toBe("international");
    expect(routeKind("DE", "SK")).toBe("international");
  });

  it("does not guess missing or malformed countries", () => {
    expect(routeKind("", "US")).toBe("unknown");
    expect(routeKind("Mexico", "MX")).toBe("unknown");
    expect(routeKind(undefined, undefined)).toBe("unknown");
  });
});
