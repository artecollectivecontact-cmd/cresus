/** Échappement HTML. */
export function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Échappement pour une réponse `application/liquid` : en plus du HTML, neutralise
 * `{` et `}` pour qu'une saisie client (ex. « {{ shop.secret }} ») ne soit jamais
 * interprétée comme du Liquid par le thème.
 */
export function escLiquid(v: unknown): string {
  return esc(v).replace(/\{/g, "&#123;").replace(/\}/g, "&#125;").replace(/%/g, "&#37;");
}
