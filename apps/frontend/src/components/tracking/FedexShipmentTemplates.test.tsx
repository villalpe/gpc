import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import FedexShipmentTemplates from "./FedexShipmentTemplates";

describe("shipment templates", () => {
  it("offers a preview-based selection and address-book search", () => {
    const html = renderToStaticMarkup(createElement(FedexShipmentTemplates, { onApply: () => {} }));
    expect(html).toContain("Buscar en libro de direcciones");
    expect(html).toContain("Select Shipment Template");
    expect(html).toContain("Revisa antes de reemplazar los datos de este CB.");
  });
});
