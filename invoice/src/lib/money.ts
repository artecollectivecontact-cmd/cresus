// Reproduit le filtre Liquid `money` de la boutique, devise par devise.
// Les montants sont manipulés en centimes (entiers) pour éviter les erreurs d'arrondi.

const DEFAULT_FORMATS: Record<string, string> = {
  EUR: "€{{amount_with_comma_separator}}",
  GBP: "£{{amount}}",
  USD: "${{amount}}",
  CAD: "${{amount}}",
  AUD: "${{amount}}",
  CHF: "CHF {{amount}}",
};

export function toCents(amount: string | number | null | undefined): number {
  if (amount === null || amount === undefined || amount === "") return 0;
  return Math.round(Number(amount) * 100);
}

function group(intPart: string, sep: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

function formatAmount(cents: number, precision: number, thousands: string, decimal: string): string {
  const neg = cents < 0;
  const abs = Math.abs(cents);
  let out: string;
  if (precision === 0) {
    out = group(String(Math.round(abs / 100)), thousands);
  } else {
    const int = Math.floor(abs / 100);
    const dec = String(abs % 100).padStart(2, "0");
    out = `${group(String(int), thousands)}${decimal}${dec}`;
  }
  return neg ? `-${out}` : out;
}

export function moneyFormatFor(currency: string, overrides: Record<string, string> = {}): string {
  return overrides[currency] || DEFAULT_FORMATS[currency] || `{{amount}} ${currency}`;
}

/** Équivalent de `{{ cents | money }}` pour la devise donnée. */
export function formatMoney(cents: number, currency: string, overrides: Record<string, string> = {}): string {
  const fmt = moneyFormatFor(currency, overrides);
  return fmt.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, key: string) => {
    switch (key) {
      case "amount":
        return formatAmount(cents, 2, ",", ".");
      case "amount_no_decimals":
        return formatAmount(cents, 0, ",", ".");
      case "amount_with_comma_separator":
        return formatAmount(cents, 2, ".", ",");
      case "amount_no_decimals_with_comma_separator":
        return formatAmount(cents, 0, ".", ",");
      case "amount_with_apostrophe_separator":
        return formatAmount(cents, 2, "'", ".");
      case "amount_with_space_separator":
        return formatAmount(cents, 2, " ", ",");
      case "amount_no_decimals_with_space_separator":
        return formatAmount(cents, 0, " ", ",");
      default:
        return formatAmount(cents, 2, ",", ".");
    }
  });
}
