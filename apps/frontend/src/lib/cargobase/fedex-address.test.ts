import { describe, expect, it } from "vitest";
import { fedexAddressErrors, normalizeFedexAddress } from "./fedex-address";
import { fedexDraftFromCargobase } from "./fedex";

describe("FedEx address lines", () => {
  const party = fedexDraftFromCargobase({}, "S123456789").sender;

  it("allows 100 characters and reports the line that exceeds the limit", () => {
    expect(fedexAddressErrors({ ...party, street_lines: ["a".repeat(100)] })).toEqual([]);
    expect(fedexAddressErrors({ ...party, street_lines: ["First", "b".repeat(101)] }))
      .toEqual(["La línea 2 supera los 100 caracteres."]);
    expect(fedexAddressErrors({ ...party, street_lines: ["First", "", "b".repeat(101)] }))
      .toEqual(["La línea 3 supera los 100 caracteres."]);
    expect(fedexAddressErrors({ ...party, street_lines: ["🚚".repeat(100)] })).toEqual([]);
  });

  it("preserves editable lines until submission and normalizes without truncating", () => {
    const edited = { ...party, street_lines: [" First ", "", "Second", "Third", "Fourth"] };
    expect(fedexAddressErrors(edited)).toContain("Usa como máximo 3 líneas de dirección.");
    expect(normalizeFedexAddress(edited).street_lines).toEqual(["First", "Second", "Third", "Fourth"]);
    expect(edited.street_lines[1]).toBe("");
  });
});
