import { gql } from "./shopify";

// Lecture d'une commande (Admin GraphQL) et écriture des metafields arte_invoice.*

export const NS = "arte_invoice";

interface Money { amount: string; currencyCode?: string }
interface MoneyBag { presentmentMoney: Money }
interface Alloc { allocatedAmountSet: MoneyBag; discountApplication: { index: number } }

export interface GqlAddress {
  name: string | null;
  company: string | null;
  address1: string | null;
  address2: string | null;
  city: string | null;
  provinceCode: string | null;
  zip: string | null;
  country: string | null;
  countryCodeV2: string | null;
}

export interface GqlOrder {
  id: string;
  name: string;
  createdAt: string;
  confirmationNumber: string | null;
  cancelledAt: string | null;
  displayFinancialStatus: string | null;
  email: string | null;
  presentmentCurrencyCode: string;
  billingAddress: GqlAddress | null;
  shippingAddress: GqlAddress | null;
  totalPriceSet: MoneyBag;
  lineItems: {
    nodes: {
      title: string;
      variantTitle: string | null;
      quantity: number;
      image: { url: string } | null;
      originalUnitPriceSet: MoneyBag;
      discountedUnitPriceSet: MoneyBag;
      discountAllocations: Alloc[];
    }[];
  };
  shippingLines: { nodes: { title: string; originalPriceSet: MoneyBag; discountAllocations: Alloc[] }[] };
  discountApplications: {
    nodes: { index: number; code?: string | null; title?: string | null }[];
  };
  taxLines: { title: string; rate: number | null; priceSet: MoneyBag }[];
  mfCompany: { value: string } | null;
  mfVat: { value: string } | null;
  mfVatValid: { value: string } | null;
  mfVatCheckedAt: { value: string } | null;
  mfIssuedAt: { value: string } | null;
}

export interface GqlShop {
  name: string;
  contactEmail: string;
  ianaTimezone: string;
  primaryDomain: { host: string };
  shopAddress: { formatted: string[] };
}

const ADDRESS = `name company address1 address2 city provinceCode zip country countryCodeV2`;
const PM = `presentmentMoney { amount currencyCode }`;

const ORDER_FIELDS = `
  id name createdAt confirmationNumber cancelledAt displayFinancialStatus email presentmentCurrencyCode
  billingAddress { ${ADDRESS} }
  shippingAddress { ${ADDRESS} }
  totalPriceSet { ${PM} }
  lineItems(first: 100) { nodes {
    title variantTitle quantity
    image { url }
    originalUnitPriceSet { ${PM} }
    discountedUnitPriceSet { ${PM} }
    discountAllocations { allocatedAmountSet { ${PM} } discountApplication { index } }
  } }
  shippingLines(first: 20) { nodes {
    title originalPriceSet { ${PM} }
    discountAllocations { allocatedAmountSet { ${PM} } discountApplication { index } }
  } }
  discountApplications(first: 50) { nodes {
    index
    ... on DiscountCodeApplication { code }
    ... on AutomaticDiscountApplication { title }
    ... on ManualDiscountApplication { title }
    ... on ScriptDiscountApplication { title }
  } }
  taxLines { title rate priceSet { ${PM} } }
  mfCompany: metafield(namespace: "${NS}", key: "company") { value }
  mfVat: metafield(namespace: "${NS}", key: "vat_number") { value }
  mfVatValid: metafield(namespace: "${NS}", key: "vat_valid") { value }
  mfVatCheckedAt: metafield(namespace: "${NS}", key: "vat_checked_at") { value }
  mfIssuedAt: metafield(namespace: "${NS}", key: "issued_at") { value }
`;

const FIND_QUERY = `
  query FindOrder($q: String!) {
    orders(first: 5, query: $q) { nodes { ${ORDER_FIELDS} } }
    shop { name contactEmail ianaTimezone primaryDomain { host } shopAddress { formatted } }
  }
`;

/** Normalise une saisie « #8887 », « 8887 »… en numéro de commande. Null si invalide. */
export function parseOrderNumber(input: string | null | undefined): string | null {
  const m = String(input ?? "").trim().replace(/^#/, "").match(/^\d{1,10}$/);
  return m ? m[0] : null;
}

export function parseConfirmation(input: string | null | undefined): string | null {
  const v = String(input ?? "").trim().toUpperCase().replace(/\s+/g, "");
  return /^[A-Z0-9]{4,20}$/.test(v) ? v : null;
}

/**
 * Renvoie la commande seulement si le couple (numéro, numéro de confirmation)
 * correspond. Sinon null — l'appelant affiche un message générique.
 */
export async function findOrder(
  orderNumber: string,
  confirmation: string
): Promise<{ order: GqlOrder; shop: GqlShop } | null> {
  const data = await gql<{ orders: { nodes: GqlOrder[] }; shop: GqlShop }>(FIND_QUERY, {
    q: `name:#${orderNumber}`,
  });
  const order = data.orders.nodes.find((o) => o.name === `#${orderNumber}`);
  if (!order || !order.confirmationNumber) return null;
  if (order.confirmationNumber.toUpperCase() !== confirmation) return null;
  return { order, shop: data.shop };
}

export interface InvoiceFields {
  company: string;
  vatNumber: string;
  vatValid: boolean;
  vatCheckedAt: string | null;
}

/** Enregistre (ou efface) société / TVA dans les metafields de la commande. */
export async function saveInvoiceFields(orderId: string, f: InvoiceFields): Promise<void> {
  const set: { key: string; type: string; value: string }[] = [];
  const del: string[] = [];
  if (f.company) set.push({ key: "company", type: "single_line_text_field", value: f.company });
  else del.push("company");
  if (f.vatNumber) {
    set.push({ key: "vat_number", type: "single_line_text_field", value: f.vatNumber });
    set.push({ key: "vat_valid", type: "boolean", value: String(f.vatValid) });
    if (f.vatCheckedAt) set.push({ key: "vat_checked_at", type: "date_time", value: f.vatCheckedAt });
  } else {
    del.push("vat_number", "vat_valid", "vat_checked_at");
  }

  if (set.length) {
    const r = await gql<{ metafieldsSet: { userErrors: { field: string[]; message: string }[] } }>(
      `mutation Set($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { field message } } }`,
      { m: set.map((s) => ({ ownerId: orderId, namespace: NS, ...s })) }
    );
    if (r.metafieldsSet.userErrors.length) throw new Error(`metafieldsSet: ${JSON.stringify(r.metafieldsSet.userErrors)}`);
  }
  if (del.length) {
    const r = await gql<{ metafieldsDelete: { userErrors: { field: string[]; message: string }[] } }>(
      `mutation Del($m: [MetafieldIdentifierInput!]!) { metafieldsDelete(metafields: $m) { userErrors { field message } } }`,
      { m: del.map((key) => ({ ownerId: orderId, namespace: NS, key })) }
    );
    if (r.metafieldsDelete.userErrors.length) throw new Error(`metafieldsDelete: ${JSON.stringify(r.metafieldsDelete.userErrors)}`);
  }
}

/** Marque la facture « avec société » comme émise : les champs sont ensuite verrouillés. */
export async function markIssued(orderId: string, at: string): Promise<void> {
  const r = await gql<{ metafieldsSet: { userErrors: { message: string }[] } }>(
    `mutation Set($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { field message } } }`,
    { m: [{ ownerId: orderId, namespace: NS, key: "issued_at", type: "date_time", value: at }] }
  );
  if (r.metafieldsSet.userErrors.length) throw new Error(`issued_at: ${JSON.stringify(r.metafieldsSet.userErrors)}`);
}
