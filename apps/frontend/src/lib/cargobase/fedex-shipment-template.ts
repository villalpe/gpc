import type { FedexDraft, FedexPackage, FedexParty } from "./fedex";

export type ShipmentTemplateData = {
  sender: FedexParty;
  recipient: FedexParty;
  packages: Omit<FedexPackage, "customs_items">[];
};

export function applyShipmentTemplate(draft: FedexDraft, template: ShipmentTemplateData): FedexDraft {
  return {
    ...draft,
    sender: { ...template.sender, street_lines: [...template.sender.street_lines] },
    recipient: { ...template.recipient, street_lines: [...template.recipient.street_lines] },
    service_type: "",
    packages: template.packages.map((pkg) => ({
      quantity: String(pkg.quantity), weight: String(pkg.weight),
      weight_units: pkg.weight_units, length: String(pkg.length), width: String(pkg.width),
      height: String(pkg.height), dimension_units: pkg.dimension_units,
      customs_items: [{
        description: "", hs_code: "", origin_country: "", quantity: "1",
        weight: "", weight_units: "", unit_price: "", customs_value: "", customs_currency: "",
      }],
    })),
  };
}
