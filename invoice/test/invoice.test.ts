import { describe, expect, it } from "vitest";
import { buildInvoice, formatInvoiceDate, formatRate, invoiceFilename } from "../src/lib/invoice";
import { formatMoney } from "../src/lib/money";
import { renderInvoiceHtml } from "../src/lib/render";
import { order6928, order6998, shop } from "./fixtures";

const eur = (c: number) => formatMoney(c, "EUR");

describe("money", () => {
  it("formate comme le filtre money de la boutique", () => {
    expect(eur(4395)).toBe("€43,95");
    expect(eur(123456)).toBe("€1.234,56");
    expect(eur(0)).toBe("€0,00");
    expect(formatMoney(4395, "GBP")).toBe("£43.95");
    expect(formatMoney(123456, "USD")).toBe("$1,234.56");
    expect(formatMoney(4395, "USD", { USD: "${{amount_no_decimals}}" })).toBe("$44");
  });
});

describe("dates et taux", () => {
  it("date en anglais, jour sur 2 chiffres, fuseau boutique", () => {
    expect(formatInvoiceDate("2026-12-17T10:00:00Z", "Europe/Paris")).toBe("December 17, 2026");
    expect(formatInvoiceDate("2026-12-06T23:30:00Z", "Europe/Paris")).toBe("December 07, 2026");
  });
  it("taux comme rate | times: 100", () => {
    expect(formatRate(0.19)).toBe("19.0");
    expect(formatRate(0.22)).toBe("22.0");
    expect(formatRate(0.055)).toBe("5.5");
    expect(formatRate(0.07)).toBe("7.0");
  });
});

describe("#6928 (Allemagne)", () => {
  const inv = buildInvoice(order6928, shop);
  it("montants attendus", () => {
    expect(eur(inv.subtotal)).toBe("€158,85");
    expect(inv.discounts.map((d) => [d.title, eur(d.amount)])).toEqual([
      ["Buy 2 Get 1 Free", "€52,95"],
      ["Free Shipping", "€4,95"],
    ]);
    expect(inv.shipping.map((s) => [s.title, eur(s.amount)])).toEqual([["Express Delivery", "€4,95"]]);
    expect(inv.taxes.map((t) => [t.label, eur(t.amount)])).toEqual([["DE MwSt (19.0%)", "€16,90"]]);
    expect(eur(inv.total)).toBe("€105,90");
    expect(inv.paid).toBe(true);
    expect(inv.invoiceNumber).toBe("INV-6928");
    expect(inv.date).toBe("November 27, 2026");
  });
  it("prix barré quand la ligne est remisée", () => {
    const html = renderInvoiceHtml(inv);
    expect(html).toContain('<span class="line-item-description-line strike">€52,95</span>');
    expect(html).toContain("<span>-€52,95</span>");
    expect(html).toContain("<span>Balance due</span>\n      <span>€0,00</span>");
    expect(html).toContain("VAT no. FR 95100636687 – 19 Rue Tustal, 33000 Bordeaux, France");
  });
  it("nom de fichier", () => {
    expect(invoiceFilename(inv)).toBe("Invoice Order #6928 Max Mustermann.pdf");
  });
});

describe("#6998 (code ARTE10 + Buy 2 Get 1 Free)", () => {
  const inv = buildInvoice(order6998, shop);
  it("une ligne par remise, code en titre, prix de ligne hors remise de commande", () => {
    expect(inv.discounts.map((d) => [d.title, eur(d.amount)])).toEqual([
      ["Buy 2 Get 1 Free", "€43,95"],
      ["Free Shipping", "€4,95"],
      ["ARTE10", "€8,79"],
    ]);
    expect(inv.lines.map((l) => eur(l.finalPrice))).toEqual(["€0,00", "€43,95", "€43,95"]);
    expect(inv.taxes[0].label).toBe("ES IVA (21.0%)");
    expect(inv.billTo?.cityLine).toBe("Madrid M 28001");
  });
});

describe("cadres en dernier, société et TVA", () => {
  it("trie les cadres après les posters", () => {
    const o = structuredClone(order6928);
    o.lineItems.nodes.unshift({ ...o.lineItems.nodes[1], title: "Black Frame" });
    const inv = buildInvoice(o, shop);
    expect(inv.lines.map((l) => l.title)).toEqual([
      "Stegosaurus - Beige",
      "Spinosaurus - Beige",
      "Tyrannosaurus - White - Limited Edition",
      "Black Frame",
    ]);
  });
  it("Bill To : nom, société, VAT, adresse", () => {
    const o = { ...order6928, mfCompany: { value: "ACME GmbH" }, mfVat: { value: "DE123456789" } };
    const html = renderInvoiceHtml(buildInvoice(o, shop));
    const bill = html.split("Bill to</p>")[1].split("</p>")[0];
    expect(bill.replace(/\s+/g, " ")).toContain(
      "Max Mustermann <br>ACME GmbH <br>VAT: DE123456789 <br>Musterstraße 1 <br>Aschaffenburg 63739 <br>Germany <br>max@example.com"
    );
  });
  it("échappe le HTML", () => {
    const o = { ...order6928, mfCompany: { value: "<script>x</script>" } };
    expect(renderInvoiceHtml(buildInvoice(o, shop))).not.toContain("<script>x");
  });
});
