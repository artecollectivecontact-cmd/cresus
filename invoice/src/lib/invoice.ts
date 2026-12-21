import type { GqlAddress, GqlOrder, GqlShop } from "./order";
import { toCents } from "./money";

// Transforme la commande GraphQL en données de facture, en suivant exactement
// la logique du modèle Liquid « Packing Slip » (voir shopify/packing-slip.liquid).

export interface InvoiceLine {
  title: string;
  variantTitle: string | null;
  imageUrl: string | null;
  quantity: number;
  originalPrice: number; // centimes, prix unitaire d'origine
  finalPrice: number; // centimes, prix unitaire après remises de ligne (= line_item.final_price)
  finalLinePrice: number; // centimes (= line_item.final_line_price)
  originalLinePrice: number;
}

export interface InvoiceAddress {
  name: string;
  company: string;
  address1: string;
  address2: string;
  cityLine: string;
  country: string;
}

export interface InvoiceData {
  orderId: string;
  orderName: string; // "#8887"
  orderNumber: string; // "8887"
  invoiceNumber: string; // "INV-8887"
  date: string; // "December 17, 2026"
  currency: string;
  shipTo: InvoiceAddress | null;
  billTo: InvoiceAddress | null;
  billToCompany: string; // société metafield (prioritaire)
  vatNumber: string;
  email: string;
  lines: InvoiceLine[];
  subtotal: number;
  discounts: { title: string; amount: number }[];
  shipping: { title: string; amount: number }[];
  taxes: { label: string; amount: number }[];
  total: number;
  paid: boolean;
  shop: { name: string; email: string; domain: string; addressSummary: string };
}

/** `{{ order.created_at | date: "%B %d, %Y" }}` dans le fuseau de la boutique. */
export function formatInvoiceDate(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "long", day: "2-digit" }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("month")} ${get("day")}, ${get("year")}`;
}

/** `{{ tax_line.rate | times: 100 }}` → "19.0", "22.0", "5.5". */
export function formatRate(rate: number | null): string {
  const pct = Math.round((rate ?? 0) * 100 * 10000) / 10000;
  return Number.isInteger(pct) ? `${pct}.0` : String(pct);
}

function address(a: GqlAddress | null): InvoiceAddress | null {
  if (!a) return null;
  return {
    name: a.name ?? "",
    company: a.company ?? "",
    address1: a.address1 ?? "",
    address2: a.address2 ?? "",
    cityLine: [a.city, a.provinceCode, a.zip].filter((x) => x && String(x).trim()).join(" "),
    country: a.country ?? "",
  };
}

export const isFrame = (title: string) => title.includes("Frame");

export function buildInvoice(order: GqlOrder, shop: GqlShop): InvoiceData {
  const number = order.name.replace("#", "");
  const all: InvoiceLine[] = order.lineItems.nodes.map((li) => {
    const originalPrice = toCents(li.originalUnitPriceSet.presentmentMoney.amount);
    const finalPrice = toCents(li.discountedUnitPriceSet.presentmentMoney.amount);
    return {
      title: li.title,
      variantTitle: li.variantTitle && li.variantTitle.trim() ? li.variantTitle : null,
      imageUrl: li.image?.url ?? null,
      quantity: li.quantity,
      originalPrice,
      finalPrice,
      finalLinePrice: finalPrice * li.quantity,
      originalLinePrice: originalPrice * li.quantity,
    };
  });
  // Passe 1 : posters et autres articles ; passe 2 : cadres en dernier (ordre stable).
  const lines = [...all.filter((l) => !isFrame(l.title)), ...all.filter((l) => isFrame(l.title))];

  // total_allocated_amount de chaque remise = somme de ses allocations (lignes + livraison).
  const allocated = new Map<number, number>();
  const addAllocs = (allocs: GqlOrder["lineItems"]["nodes"][number]["discountAllocations"]) => {
    for (const a of allocs) {
      const i = a.discountApplication.index;
      allocated.set(i, (allocated.get(i) ?? 0) + toCents(a.allocatedAmountSet.presentmentMoney.amount));
    }
  };
  order.lineItems.nodes.forEach((li) => addAllocs(li.discountAllocations));
  order.shippingLines.nodes.forEach((sl) => addAllocs(sl.discountAllocations));

  const discounts = [...order.discountApplications.nodes]
    .sort((a, b) => a.index - b.index)
    .map((d) => ({ title: d.title ?? d.code ?? "Discount", amount: allocated.get(d.index) ?? 0 }));

  const company = order.mfCompany?.value?.trim() ?? "";
  const vat = order.mfVat?.value?.trim() ?? "";

  const s = shop.shopAddress.formatted;
  return {
    orderId: order.id,
    orderName: order.name,
    orderNumber: number,
    invoiceNumber: `INV-${number}`,
    date: formatInvoiceDate(order.createdAt, shop.ianaTimezone),
    currency: order.presentmentCurrencyCode,
    shipTo: address(order.shippingAddress),
    billTo: address(order.billingAddress),
    billToCompany: company,
    vatNumber: vat,
    email: order.email ?? "",
    lines,
    subtotal: lines.reduce((sum, l) => sum + l.originalLinePrice, 0),
    discounts,
    shipping: order.shippingLines.nodes.map((sl) => ({ title: sl.title, amount: toCents(sl.originalPriceSet.presentmentMoney.amount) })),
    taxes: order.taxLines.map((t) => ({ label: `${t.title} (${formatRate(t.rate)}%)`, amount: toCents(t.priceSet.presentmentMoney.amount) })),
    total: toCents(order.totalPriceSet.presentmentMoney.amount),
    paid: order.displayFinancialStatus === "PAID",
    shop: {
      name: shop.name,
      email: shop.contactEmail,
      domain: shop.primaryDomain.host,
      // shop_address.summary : "19 Rue Tustal, 33000 Bordeaux, France" (sans le nom de la boutique)
      addressSummary: (s[0] === shop.name ? s.slice(1) : s).join(", "),
    },
  };
}

/** Nom du fichier : « Invoice Order #8887 Salvatore Raccardi.pdf ». */
export function invoiceFilename(inv: InvoiceData): string {
  const who = (inv.billTo?.name || inv.shipTo?.name || "").replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").trim();
  return `Invoice Order ${inv.orderName}${who ? ` ${who}` : ""}.pdf`;
}
