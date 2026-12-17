import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import FedexPayers from "./FedexPayers";
import FedexRequired from "./FedexRequired";

describe("FedEx required indicators", () => {
  it.each([
    ["both", "tarifas y guía"],
    ["shipment", "guía"],
    ["rates", "tarifas"],
    ["notification", "aviso seleccionado"],
    ["email", "envío de correo"],
  ] as const)("identifies the %s requirement in text as well as color", (requirement, text) => {
    const html = renderToStaticMarkup(createElement(FedexRequired, { for: requirement }));
    expect(html).toContain('aria-hidden="true">*</span>');
    expect(html).toContain("Obligatorio para");
    expect(html).toContain(`(${text})`);
  });

  it("explains that a third-party account can be selected or entered", () => {
    const html = renderToStaticMarkup(createElement(FedexPayers, {
      selected: null,
      onSelect: () => {},
      number: "",
      onNumberChange: () => {},
    }));
    expect(html).toContain("Cuenta FedEx del tercero");
    expect(html).toContain("(guía)");
    expect(html).toContain("Selecciona una cuenta guardada o escribe una cuenta nueva.");
    expect(html).toContain('required=""');
  });
});
