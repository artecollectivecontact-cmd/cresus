/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // Chromium (binaire brotli) et puppeteer ne doivent pas être bundlés.
    serverComponentsExternalPackages: ["@sparticuz/chromium", "puppeteer-core"],
    // La police Noto Sans est lue sur disque au rendu : l'embarquer dans les fonctions.
    outputFileTracingIncludes: {
      "/api/**": ["./fonts/**"],
    },
  },
};
export default nextConfig;
