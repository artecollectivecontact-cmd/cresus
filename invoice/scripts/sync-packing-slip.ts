// Étape 3 (boutique, validation requise) : recopie le modèle « Packing Slip »
// dans ses 5 traductions (it, de, fr, es, pt-PT) via translationsRegister (clé "body").
//
// Par défaut : simulation (n'écrit rien). Ajouter --apply pour écrire.
// Usage : SHOPIFY_SHOP=… SHOPIFY_ADMIN_TOKEN=… npx tsx scripts/sync-packing-slip.ts [--apply]
//
// Le modèle anglais lui-même se modifie dans l'admin (Réglages → Expédition →
// Bons de livraison) en collant shopify/packing-slip.liquid. Ce script lit
// ensuite le modèle enregistré et le recopie à l'identique dans les traductions.
import { gql } from "../src/lib/shopify";

const LOCALES = ["it", "de", "fr", "es", "pt-PT"];
const apply = process.argv.includes("--apply");

interface Res {
  translatableResources: {
    nodes: {
      resourceId: string;
      translatableContent: { key: string; value: string; digest: string; locale: string }[];
    }[];
  };
}

async function main() {
  const data = await gql<Res>(`{
    translatableResources(first: 5, resourceType: PACKING_SLIP_TEMPLATE) {
      nodes { resourceId translatableContent { key value digest locale } }
    }
  }`);
  const res = data.translatableResources.nodes[0];
  if (!res) throw new Error("Aucun modèle Packing Slip trouvé");
  const body = res.translatableContent.find((c) => c.key === "body");
  if (!body) throw new Error("Clé body absente");
  console.log(`Modèle ${res.resourceId} — ${body.value.length} caractères, contient arte_invoice : ${body.value.includes("arte_invoice")}`);

  for (const locale of LOCALES) {
    if (!apply) {
      console.log(`[simulation] ${locale} : recopierait le modèle`);
      continue;
    }
    const r = await gql<{ translationsRegister: { userErrors: { field: string[]; message: string }[] } }>(
      `mutation Reg($id: ID!, $t: [TranslationInput!]!) {
        translationsRegister(resourceId: $id, translations: $t) { userErrors { field message } }
      }`,
      { id: res.resourceId, t: [{ key: "body", locale, value: body.value, translatableContentDigest: body.digest }] }
    );
    const errs = r.translationsRegister.userErrors;
    console.log(`${locale} : ${errs.length ? `ERREUR ${JSON.stringify(errs)}` : "OK"}`);
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
