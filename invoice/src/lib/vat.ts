// Validation des numéros de TVA : format par pays, puis VIES pour l'UE.

const EU_FORMATS: Record<string, RegExp> = {
  AT: /^U\d{8}$/,
  BE: /^[01]\d{9}$/,
  BG: /^\d{9,10}$/,
  CY: /^\d{8}[A-Z]$/,
  CZ: /^\d{8,10}$/,
  DE: /^\d{9}$/,
  DK: /^\d{8}$/,
  EE: /^\d{9}$/,
  EL: /^\d{9}$/,
  ES: /^[A-Z0-9]\d{7}[A-Z0-9]$/,
  FI: /^\d{8}$/,
  FR: /^[A-HJ-NP-Z0-9]{2}\d{9}$/,
  HR: /^\d{11}$/,
  HU: /^\d{8}$/,
  IE: /^(\d{7}[A-W][A-I]?|\d[A-Z+*]\d{5}[A-W])$/,
  IT: /^\d{11}$/,
  LT: /^(\d{9}|\d{12})$/,
  LU: /^\d{8}$/,
  LV: /^\d{11}$/,
  MT: /^\d{8}$/,
  NL: /^\d{9}B\d{2}$/,
  PL: /^\d{10}$/,
  PT: /^\d{9}$/,
  RO: /^\d{2,10}$/,
  SE: /^\d{12}$/,
  SI: /^\d{8}$/,
  SK: /^\d{10}$/,
  XI: /^(\d{9}|\d{12}|GD\d{3}|HA\d{3})$/, // Irlande du Nord : passe par VIES
};
const UK_FORMAT = /^(\d{9}|\d{12}|GD\d{3}|HA\d{3})$/;

/** Majuscules, sans espaces ni ponctuation ; ajoute le préfixe pays si absent ; GR → EL. */
export function normalizeVat(input: string, billingCountry?: string | null): string {
  let v = input.toUpperCase().replace(/[^A-Z0-9+*]/g, "");
  if (!v) return "";
  if (/^\d/.test(v) && billingCountry) v = (billingCountry.toUpperCase() === "GR" ? "EL" : billingCountry.toUpperCase()) + v;
  if (v.startsWith("GR")) v = "EL" + v.slice(2);
  return v;
}

export type VatCheck =
  | { ok: true; vatValid: boolean; checkedAt: string | null; note?: string }
  | { ok: false; error: string };

type ViesResult = "valid" | "invalid" | "unavailable";

async function checkVies(country: string, number: string): Promise<ViesResult> {
  try {
    const res = await fetch("https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ countryCode: country, vatNumber: number }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) return "unavailable";
    const data = (await res.json()) as { valid?: boolean; userError?: string };
    if (data.userError && !["VALID", "INVALID"].includes(data.userError)) return "unavailable";
    if (typeof data.valid !== "boolean") return "unavailable";
    return data.valid ? "valid" : "invalid";
  } catch {
    return "unavailable";
  }
}

export async function validateVat(vat: string): Promise<VatCheck> {
  if (vat.length < 4 || vat.length > 20) return { ok: false, error: "This VAT number doesn't look right. Please check it and include the country prefix (e.g. IT12345678901)." };
  const prefix = vat.slice(0, 2);
  const rest = vat.slice(2);

  if (prefix === "GB") {
    if (!UK_FORMAT.test(rest)) return { ok: false, error: "This UK VAT number doesn't look right (expected GB followed by 9 digits)." };
    return { ok: true, vatValid: false, checkedAt: null, note: "format-only" };
  }

  const fmt = EU_FORMATS[prefix];
  if (!fmt) {
    // Hors UE / UK : pas de format connu, on enregistre sans vérification.
    if (!/^[A-Z]{2}[A-Z0-9]{2,18}$/.test(vat)) return { ok: false, error: "Please include the country prefix (e.g. IT12345678901)." };
    return { ok: true, vatValid: false, checkedAt: null, note: "unchecked-country" };
  }
  if (!fmt.test(rest)) return { ok: false, error: "This VAT number doesn't match the expected format for its country. Please check it." };

  const result = await checkVies(prefix, rest);
  const checkedAt = new Date().toISOString();
  if (result === "invalid") return { ok: false, error: "This VAT number isn't registered in the EU VIES database. Please check it." };
  if (result === "unavailable") return { ok: true, vatValid: false, checkedAt, note: "vies-unavailable" };
  return { ok: true, vatValid: true, checkedAt };
}
