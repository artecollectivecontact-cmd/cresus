import { config } from "./config";

// HTML → PDF avec puppeteer-core. Sur Vercel : @sparticuz/chromium.
// En local : CHROME_EXECUTABLE_PATH (ex. Chrome/Chromium installé).

const PAGE_MM = { A4: { w: 210, h: 297 }, Letter: { w: 215.9, h: 279.4 } };
const MARGIN_MM = 10; // marges d'impression par défaut d'un navigateur (~0,4 in)
const PX_PER_MM = 96 / 25.4;
const CONTENT_PX = 831 + 16; // .wrapper (831px) + marges par défaut du <body>

async function launch() {
  const puppeteer = (await import("puppeteer-core")).default;
  if (config.chromePath()) {
    return puppeteer.launch({ executablePath: config.chromePath(), headless: true, args: ["--no-sandbox"] });
  }
  const chromium = (await import("@sparticuz/chromium")).default;
  return puppeteer.launch({
    args: chromium.args,
    executablePath: await chromium.executablePath(),
    headless: true,
  });
}

export async function htmlToPdf(html: string): Promise<Buffer> {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: CONTENT_PX, height: 1200 });
    await page.setContent(html, { waitUntil: "load", timeout: 20_000 });
    await page.evaluate(() => document.fonts.ready);
    const fmt = config.pdfFormat();
    // Comme « Imprimer » dans le navigateur : la page de 831px est réduite pour tenir en largeur.
    const printable = (PAGE_MM[fmt].w - 2 * MARGIN_MM) * PX_PER_MM;
    const scale = Math.min(1, Math.round((printable / CONTENT_PX) * 1000) / 1000);
    const pdf = await page.pdf({
      format: fmt,
      printBackground: true,
      scale,
      margin: { top: `${MARGIN_MM}mm`, right: `${MARGIN_MM}mm`, bottom: `${MARGIN_MM}mm`, left: `${MARGIN_MM}mm` },
    });
    return Buffer.from(pdf);
  } finally {
    await browser.close();
  }
}
