import type { GqlOrder, GqlShop } from "../src/lib/order";

// Commandes de test : montants réels (#6928, #6998), données personnelles fictives.

export const shop: GqlShop = {
  name: "Arte Collective",
  contactEmail: "support@arte-collective.com",
  ianaTimezone: "Europe/Paris",
  primaryDomain: { host: "arte-collective.com" },
  shopAddress: { formatted: ["Arte Collective", "19 Rue Tustal", "33000 Bordeaux", "France"] },
};

const pm = (amount: string, currencyCode = "EUR") => ({ presentmentMoney: { amount, currencyCode } });
const alloc = (amount: string, index: number) => ({ allocatedAmountSet: pm(amount), discountApplication: { index } });
const addr = (over: Partial<GqlOrder["billingAddress"]> = {}) => ({
  name: "Max Mustermann",
  company: null,
  address1: "Musterstraße 1",
  address2: null,
  city: "Aschaffenburg",
  provinceCode: null,
  zip: "63739",
  country: "Germany",
  countryCodeV2: "DE",
  ...over,
});
const noMf = { mfCompany: null, mfVat: null, mfVatValid: null, mfVatCheckedAt: null, mfIssuedAt: null };
const img = "https://cdn.shopify.com/s/files/1/0960/6273/4671/files/A1_unframed_v2_129c9b9e-183c-4358-8740-1f33af3c6de1.png?v=1788185208";

export const order6928: GqlOrder = {
  id: "gid://shopify/Order/1",
  name: "#6928",
  createdAt: "2026-11-27T15:26:06Z",
  confirmationNumber: "4X51FFFG0",
  cancelledAt: null,
  displayFinancialStatus: "PAID",
  email: "max@example.com",
  presentmentCurrencyCode: "EUR",
  billingAddress: addr(),
  shippingAddress: addr(),
  totalPriceSet: pm("105.9"),
  lineItems: {
    nodes: [
      { title: "Stegosaurus - Beige", variantTitle: "A1 / Matte", quantity: 1, image: { url: img }, originalUnitPriceSet: pm("52.95"), discountedUnitPriceSet: pm("0.0"), discountAllocations: [alloc("52.95", 0)] },
      { title: "Spinosaurus - Beige", variantTitle: "A1 / Matte", quantity: 1, image: { url: img }, originalUnitPriceSet: pm("52.95"), discountedUnitPriceSet: pm("52.95"), discountAllocations: [alloc("0.0", 0)] },
      { title: "Tyrannosaurus - White - Limited Edition", variantTitle: "A1 / Matte", quantity: 1, image: { url: img }, originalUnitPriceSet: pm("52.95"), discountedUnitPriceSet: pm("52.95"), discountAllocations: [alloc("0.0", 0)] },
    ],
  },
  shippingLines: { nodes: [{ title: "Express Delivery", originalPriceSet: pm("4.95"), discountAllocations: [alloc("4.95", 1)] }] },
  discountApplications: { nodes: [{ index: 0, title: "Buy 2 Get 1 Free" }, { index: 1, title: "Free Shipping" }] },
  taxLines: [{ title: "DE MwSt", rate: 0.19, priceSet: pm("16.9") }],
  ...noMf,
};

export const order6998: GqlOrder = {
  ...order6928,
  name: "#6998",
  confirmationNumber: "5HU7L9TL0",
  billingAddress: addr({ city: "Madrid", provinceCode: "M", zip: "28001", country: "Spain", countryCodeV2: "ES" }),
  totalPriceSet: pm("79.11"),
  lineItems: {
    nodes: [
      { title: "Human after all", variantTitle: "A2 / Matte", quantity: 1, image: null, originalUnitPriceSet: pm("43.95"), discountedUnitPriceSet: pm("0.0"), discountAllocations: [alloc("43.95", 0), alloc("0.0", 2)] },
      { title: "Turing test", variantTitle: "A2 / Matte", quantity: 1, image: null, originalUnitPriceSet: pm("43.95"), discountedUnitPriceSet: pm("43.95"), discountAllocations: [alloc("0.0", 0), alloc("4.4", 2)] },
      { title: "Error 404", variantTitle: "A2 / Matte", quantity: 1, image: null, originalUnitPriceSet: pm("43.95"), discountedUnitPriceSet: pm("43.95"), discountAllocations: [alloc("0.0", 0), alloc("4.39", 2)] },
    ],
  },
  shippingLines: { nodes: [{ title: "Express Delivery", originalPriceSet: pm("4.95"), discountAllocations: [alloc("4.95", 1)] }] },
  discountApplications: { nodes: [{ index: 0, title: "Buy 2 Get 1 Free" }, { index: 1, title: "Free Shipping" }, { index: 2, code: "ARTE10" }] },
  taxLines: [{ title: "ES IVA", rate: 0.21, priceSet: pm("13.73") }],
};
