import { describe, expect, it } from "vitest";
import { fedexDraftFromCargobase } from "./fedex";
import { applyShipmentTemplate } from "./fedex-shipment-template";

describe("shipment template", () => {
  it("reuses parties and packages without copying commodity or changing current CB and payer", () => {
    const draft = fedexDraftFromCargobase({}, "S123456789", new Date("2026-12-18T12:00:00"));
    draft.payment_type = "MYACCOUNT";
    draft.service_type = "FEDEX_2_DAY";
    const sender = { ...draft.sender, company_name: "Origin", street_lines: ["1 Main"] };
    const recipient = { ...draft.recipient, company_name: "Destination" };
    const result = applyShipmentTemplate(draft, {
      sender, recipient,
      packages: [{
        quantity: "2", weight: "1.5", weight_units: "LB", length: "8", width: "7",
        height: "6", dimension_units: "IN",
      }],
    });
    expect(result.cb_number).toBe("S123456789");
    expect(result.ship_date).toBe(draft.ship_date);
    expect(result.payment_type).toBe("MYACCOUNT");
    expect(result.service_type).toBe("");
    expect(result.sender.company_name).toBe("Origin");
    expect(result.recipient.company_name).toBe("Destination");
    expect(result.packages[0].quantity).toBe("2");
    expect(result.packages[0].customs_items[0].description).toBe("");
    result.sender.street_lines[0] = "Changed";
    expect(sender.street_lines[0]).toBe("1 Main");
  });
});
