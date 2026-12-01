import { describe, expect, it } from "vitest";
import { isManualQuote } from "./manual-quote";

describe("special carrier-free quotes", () => {
  it("recognizes either field independently", () => {
    expect(isManualQuote({ freight: " On board courier (OBC) ", quote_title: "Other" })).toBe(true);
    expect(isManualQuote({ freight: "Other", quote_title: "Hand Carry & Ground Expedite" })).toBe(true);
    expect(isManualQuote({
      freight: "On board courier   (OBC) - International",
      quote_title: "Other",
    })).toBe(true);
  });

  it("does not match ordinary or unselected quotes", () => {
    expect(isManualQuote({ freight: "Parcel", quote_title: "Other" })).toBe(false);
    expect(isManualQuote(undefined)).toBe(false);
  });
});
