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

const URL = "https://tasks.prefill.here/";

/** schema.org data for the page. The questions are the ones shown on it. */
export const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "SoftwareApplication",
      name: "prefill Tasks",
      url: URL,
      description: "A to-do list with boards, a calendar and reminders, encrypted in your browser. Open source, self-hostable, and free up to 100 MB.",
      applicationCategory: "ProductivityApplication",
      operatingSystem: "Web",
      image: `${URL}demo/og.png`,
      featureList: ["Type a task as a sentence: dates, repeats, #tags and priority", "Lists, boards with sections and a calendar", "Subtasks, notes and encrypted file attachments", "Reminders"],
      // Keep in step with the prices shown on the page.
      offers: [
        { "@type": "Offer", name: "Free, 100 MB", price: "0", priceCurrency: "USD" },
        { "@type": "Offer", name: "prefill, 100 GB, monthly", price: "5", priceCurrency: "USD" },
        { "@type": "Offer", name: "prefill, 100 GB, yearly", price: "50", priceCurrency: "USD" },
      ],
      publisher: { "@type": "Organization", name: "prefill", url: "https://prefill.here/" },
      sameAs: "https://github.com/sahil0x01/prefill-tasks",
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
