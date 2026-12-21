// Réglages de l'outil, lus dans les variables d'environnement (Vercel).

export const SHOPIFY_API_VERSION = process.env.SHOPIFY_API_VERSION || "2025-10";

export const config = {
  shop: () => process.env.SHOPIFY_SHOP || "",
  adminToken: () => process.env.SHOPIFY_ADMIN_TOKEN || "",
  clientId: () => process.env.SHOPIFY_CLIENT_ID || "",
  /** Secret de l'app : sert au client-credentials grant ET à la signature du proxy d'app. */
  apiSecret: () => process.env.SHOPIFY_API_SECRET || process.env.SHOPIFY_CLIENT_SECRET || "",
  /** URL publique du projet Vercel (plan B : lien signé servi hors proxy). */
  publicUrl: () => (process.env.PUBLIC_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "")).replace(/\/$/, ""),
  /** "proxy" : PDF renvoyé à travers le proxy Shopify. "signed" : redirection vers une URL signée (5 min, usage unique). */
  pdfDelivery: () => (process.env.PDF_DELIVERY === "proxy" ? "proxy" : "signed") as "proxy" | "signed",
  /** Format papier du PDF. */
  pdfFormat: () => (process.env.PDF_FORMAT === "Letter" ? "Letter" : "A4") as "A4" | "Letter",
  /** Chemin d'un Chrome local (dev). Sur Vercel, @sparticuz/chromium est utilisé. */
  chromePath: () => process.env.CHROME_EXECUTABLE_PATH || "",
  supportEmail: () => process.env.SUPPORT_EMAIL || "support@arte-collective.com",
  /** Chemin public du proxy sur la boutique. */
  proxyPath: () => process.env.PROXY_PATH || "/apps/invoice",
  /** Formats monétaires par devise (JSON), ex. {"USD":"${{amount}}"}. Fusionné avec les défauts. */
  moneyFormats: (): Record<string, string> => {
    try {
      return JSON.parse(process.env.MONEY_FORMATS || "{}");
    } catch {
      return {};
    }
  },
  legal: {
    line1: () => process.env.LEGAL_LINE_1 || "SIREN 100636687 – RCS Bordeaux",
    vat: () => process.env.LEGAL_VAT || "VAT no. FR 95100636687",
  },
};
