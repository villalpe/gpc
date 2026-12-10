import { describe, expect, it } from "vitest";
import { extractApiErrorMessage } from "./api-error";

describe("extractApiErrorMessage", () => {
  it("usa message o detail cuando existen", () => {
    expect(extractApiErrorMessage({ message: "Falló" }, "x")).toBe("Falló");
    expect(extractApiErrorMessage({ detail: "Sin permiso" }, "x")).toBe("Sin permiso");
  });

  it("muestra errores anidados de origen con su campo", () => {
    expect(
      extractApiErrorMessage({ origin: { postal_code: ["Mínimo 4 caracteres."] } }, "x"),
    ).toBe("Origen / C.P.: Mínimo 4 caracteres.");
  });

  it("indica el número de paquete", () => {
    expect(
      extractApiErrorMessage({ parcels: [{}, { length: ["Se requiere un entero."] }] }, "x"),
    ).toBe("Paquete 2 / Largo: Se requiere un entero.");
  });

  it("usa el texto de respaldo sin información", () => {
    expect(extractApiErrorMessage(null, "x")).toBe("x");
    expect(extractApiErrorMessage({}, "x")).toBe("x");
  });
});
