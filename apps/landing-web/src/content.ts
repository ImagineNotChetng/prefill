/** Everything on this page that is particular to Journal. */
export const PRODUCT: {
  name: string;
  repo: string;
  devAppUrl: string;
  headline: string;
  lead: string;
  underButtons: string;
  /** Describes the looping hero video for screen readers. */
  heroLabel: string;
  /** chapters: where each part of the recorded tour starts, in seconds. */
  tour: { title: string; text: string; chapters: { t: number; title: string }[] };
  features: { title: string; items: { title: string; text: string; shot: string; alt: string }[] };
  steps: string[];
  example: string;
  closing: string;
  faq: string[][];
} = {
  "name": "Journal",
  "repo": "https://github.com/sahil0x01/prefill-journal",
  "devAppUrl": "http://localhost:5182",
  "headline": "A journal only you can read.",
  "lead": "One page a day, encrypted in your browser before it's saved. Open source, and free to self-host.",
  "underButtons": "Free up to 100 MB. Uses your prefill account, so Notes and Tasks open with it too.",
  "heroLabel": "prefill Journal in use: writing today's page, drawing on it, adding a photo, finding a day on the calendar, searching, switching themes, and the journal as the server sees it",
  "tour": {
    "title": "A day in Journal.",
    "text": "Writing today's page, drawing on it, adding a photo, and finding an old day again.",
    "chapters": [
      { "t": 0, "title": "Today's page" },
      { "t": 18.4, "title": "Five pens" },
      { "t": 24.9, "title": "Draw on the page" },
      { "t": 32, "title": "Photos and files" },
      { "t": 40.3, "title": "Turn back the pages" },
      { "t": 46.2, "title": "A calendar of your days" },
      { "t": 57, "title": "Search every page" },
      { "t": 62.4, "title": "On this day" },
      { "t": 66.3, "title": "Make it yours" },
      { "t": 73.8, "title": "What the server stores" },
      { "t": 79.5, "title": "Keys live only in memory" }
    ]
  },
  "features": {
    "title": "Write, draw and look back.",
    "items": [
      {
        "title": "A page a day",
        "text": "Lined, dotted, grid or blank paper, and five pens. Today's page is what opens.",
        "shot": "/demo/shot-page.jpg",
        "alt": "Today's page in the Sepia theme, with two lines written in fountain pen, a photo of a frosty park and a doodled star"
      },
      {
        "title": "Drawings and attachments",
        "text": "Draw on the page with a mouse or stylus, and add photos, video, sound and files.",
        "shot": "/demo/shot-drawing.jpg",
        "alt": "A page with a hand-drawn sun and gulls above a taped-in photo of the sea"
      },
      {
        "title": "Find any day",
        "text": "A calendar, search across every page, and what you wrote on this day in past years.",
        "shot": "/demo/shot-calendar.jpg",
        "alt": "The November calendar with every written day marked and the 22nd picked"
      }
    ]
  },
  "steps": [
    "Your password makes the key, in your browser.",
    "Pages and files are encrypted before they're uploaded.",
    "The server only ever gets the encrypted copy."
  ],
  "example": "Walked home the long way. The jacarandas have started, and I finally called Dad.",
  "closing": "Start writing in private",
  "faq": [
    [
      "What is prefill Journal?",
      "prefill Journal is an open-source online journal with one page a day. Every page, photo and file is encrypted in your browser before it's saved, so the server can't read it."
    ],
    [
      "Can you read my journal?",
      "No. Your prefill password makes the key in your browser, and it is never sent to us."
    ],
    [
      "Do I need a separate account for each app?",
      "No. One prefill account works in Notes, Journal, Tasks, Drive, Docs and Sheets."
    ],
    [
      "What if I forget my password?",
      "Use the recovery key you get at signup. Lose both and your pages can't be decrypted."
    ],
    [
      "Can I take my writing with me?",
      "Yes. Export everything as Markdown, one file per day, with your photos, files and drawings."
    ],
    [
      "What does it cost?",
      "Hosted prefill is free for up to 100 MB, with every feature included. The paid prefill plan gives 100 GB for $5 a month or $50 a year. One plan covers every prefill app, and you manage it from the account page in any of them."
    ]
  ]
};
