// Run at build time (scripts/prerender.mjs), so crawlers and answer engines that don't run
// JavaScript get the whole page as HTML.
import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { App } from "./App";
import { PRODUCT } from "./content";

const FAQ = PRODUCT.faq;

export const html = renderToString(
  <StrictMode>
    <App />
  </StrictMode>,
);

const URL = "https://journal.prefill.here/";

/** schema.org data for the page. The questions are the ones shown on it. */
export const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "SoftwareApplication",
      name: "prefill Journal",
      url: URL,
      description: "A private journal, encrypted in your browser before it's saved. Open source, self-hostable, and free up to 100 MB.",
      applicationCategory: "ProductivityApplication",
      operatingSystem: "Web",
      image: `${URL}demo/og.png`,
      featureList: ["A page a day on lined, dotted, grid or blank paper, with five pens", "Drawings, photos, video, sound and files on the page", "A calendar of your days, search, and On this day", "Export everything as Markdown"],
      // Keep in step with the prices shown on the page.
      offers: [
        { "@type": "Offer", name: "Free, 100 MB", price: "0", priceCurrency: "USD" },
        { "@type": "Offer", name: "prefill, 100 GB, monthly", price: "5", priceCurrency: "USD" },
        { "@type": "Offer", name: "prefill, 100 GB, yearly", price: "50", priceCurrency: "USD" },
      ],
      publisher: { "@type": "Organization", name: "prefill", url: "https://prefill.here/" },
      sameAs: "https://github.com/sahil0x01/prefill-journal",
    },
    {
      "@type": "FAQPage",
      mainEntity: FAQ.map(([question, answer]) => ({
        "@type": "Question",
        name: question,
        acceptedAnswer: { "@type": "Answer", text: answer },
      })),
    },
  ],
};
