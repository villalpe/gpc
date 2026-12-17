type Requirement = "both" | "shipment" | "rates" | "notification" | "email";

const descriptions: Record<Requirement, string> = {
  both: "tarifas y guía",
  shipment: "guía",
  rates: "tarifas",
  notification: "aviso seleccionado",
  email: "envío de correo",
};

export default function FedexRequired({ for: requirement }: { for: Requirement }) {
  return (
    <span className="ml-1 text-xs font-medium text-rose-700 dark:text-rose-300">
      <span aria-hidden="true">*</span>
      <span className="sr-only"> Obligatorio para </span>
      {" "}({descriptions[requirement]})
    </span>
  );
}
