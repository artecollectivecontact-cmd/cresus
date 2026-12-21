# Download your invoice — Arte Collective

Outil client public : sur `arte-collective.com/apps/invoice`, le client retrouve sa
commande, ajoute (s'il le souhaite) une société et un numéro de TVA, puis télécharge
sa facture PDF, identique au modèle Shopify « Packing Slip ».

Projet **Vercel séparé** (dossier racine : `invoice/`), indépendant de Crésus.

```
Client ──> arte-collective.com/apps/invoice ──(proxy Shopify signé)──> Vercel /api/proxy
                                                    │  Admin GraphQL (commande, metafields)
                                                    └─ HTML facture ──> PDF (Chromium headless)
```

## Structure

```
src/app/api/proxy/route.ts  → point d'entrée du proxy d'app (pages en application/liquid)
src/app/api/pdf/route.ts    → plan B : téléchargement par lien signé (5 min, usage unique)
src/lib/
  proxy-auth.ts  → vérification HMAC du proxy (+ rejeu > 15 min refusé)
  order.ts       → lecture commande (numéro + n° de confirmation), metafields arte_invoice.*
  invoice.ts     → règles de la facture (tri cadres, subtotal, remises, TVA, date…)
  money.ts       → filtre `money` (€43,95, £43.95, $43.95)
  render.ts      → HTML/CSS du modèle Packing Slip + police Noto Sans embarquée
  pdf.ts         → puppeteer-core + @sparticuz/chromium
  vat.ts         → formats par pays + VIES
  store.ts       → Upstash : limitation de débit, journal, jetons de téléchargement
  page.ts        → pages client (recherche, commande, société/TVA)
shopify/         → fichiers à appliquer sur la boutique (après validation)
scripts/         → PDF d'exemple, recopie du modèle dans les traductions
fonts/           → Noto Sans (variable, OFL)
```

## Commandes

```bash
npm install
npm test            # calculs (#6928, #6998…) + parcours proxy simulé
npm run typecheck
CHROME_EXECUTABLE_PATH=/chemin/vers/chrome npm run sample -- 6928 /tmp/test.pdf
```

## Déploiement

1. Vercel → **New Project** → dépôt `cresus`, **Root Directory = `invoice`**.
2. Variables d'environnement : voir `.env.example` (`SHOPIFY_*`, `UPSTASH_*`, `PDF_DELIVERY`, `PUBLIC_URL`).
3. Custom app (Dev Dashboard → Apps → Create app) :
   - scopes `read_orders`, `read_all_orders`, `write_orders`, `write_app_proxy` ;
   - Versions → Create a version → **App proxy** : prefix `apps`, subpath `invoice`,
     URL `https://<projet>.vercel.app/api/proxy` ;
   - publier la version, installer l'app sur la boutique, puis copier
     Client ID / Client secret dans Vercel (`SHOPIFY_CLIENT_ID`, `SHOPIFY_API_SECRET`) et redéployer.

## Étapes qui touchent la boutique (validation de Bastien avant chacune)

| # | Étape | Fichier prêt |
|---|---|---|
| 1 | Créer la custom app + proxy d'app | — (Dev Dashboard) |
| 2 | Définitions des metafields `arte_invoice.*` | `shopify/metafield-definitions.graphql` |
| 3 | Modèle « Packing Slip » + 5 traductions | `shopify/packing-slip.liquid`, `scripts/sync-packing-slip.ts` (simulation par défaut, `--apply` pour écrire) |
| 4 | Lien dans « Confirmation de commande » | `shopify/order-confirmation-snippet.liquid` |

## Choix faits (écarts ou précisions par rapport au plan)

- **Verrouillage** : un 5ᵉ metafield `arte_invoice.issued_at` (date_time) est posé au
  premier téléchargement d'une facture avec société **ou** TVA. Ensuite, les champs
  ne sont plus modifiables (message vers support@).
- **TVA refusée par VIES** : le numéro n'est pas enregistré et le client voit un message.
  VIES indisponible : enregistré avec `vat_valid = false`. UK (GB) : format seulement.
  Autres pays hors UE : enregistré sans vérification (`vat_valid = false`).
  Sans préfixe pays, celui de l'adresse de facturation est ajouté (GR → EL).
- **Limitation de débit** : 10 recherches **échouées** par IP / 10 min (anti-énumération),
  et 60 requêtes au total par IP / 10 min, pour ne pas bloquer un client qui enregistre puis télécharge.
- **Prix par ligne** : `discountedUnitPriceSet` = `line_item.final_price` en Liquid
  (remises de ligne seulement ; un code sur toute la commande comme ARTE10 n'apparaît
  que dans sa propre ligne de remise, comme dans le modèle).
- **Bill To** : la société saisie remplace celle de l'adresse de facturation si les deux existent.
- **Pied de page** : nom, e-mail de contact (`support@…`) et domaine lus dans Shopify ;
  SIREN / n° de TVA via `LEGAL_LINE_1` / `LEGAL_VAT` (valeurs du plan par défaut).
- **PDF** : A4, marges 10 mm, page de 831 px réduite pour tenir en largeur (comme « Imprimer »).

## À vérifier en conditions réelles

- [ ] Le proxy transmet-il un PDF binaire (`PDF_DELIVERY=proxy`) ? Sinon garder `signed`
      (défaut) et vérifier que la redirection 303 du proxy est bien suivie.
- [ ] L'en-tête `X-Forwarded-For` reçu contient bien l'IP du client (sinon tous les
      clients partageraient le même compteur de limitation).
- [ ] Format `money` USD : la devise de la boutique est formatée `${{amount_no_decimals}}`.
      Comparer avec une facture US imprimée et ajuster `MONEY_FORMATS` si besoin.
- [ ] `order.metafields.arte_invoice.*.value` est accessible dans le modèle Packing Slip.
- [ ] Variable `confirmation_number` dans la notification de confirmation.
- [ ] Plan de test : #6928, #8887, #6998, une commande US, une commande avec cadre,
      comparées côte à côte avec l'impression Shopify.

## Limites connues (v1)

- Montants toujours TTC, même avec un n° de TVA (pas d'autoliquidation).
- Remboursements partiels : facture d'origine telle quelle, sans avoir.
- Commandes annulées : pas de facture.
