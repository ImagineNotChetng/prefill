import { useEffect, useRef, useState, type ReactNode } from "react";
import { EncryptDemo } from "./components/EncryptDemo";

export function App() {
  useReveal();
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:bg-ink focus:px-3 focus:py-2 focus:text-paper"
      >
        Skip to content
      </a>
      <Header />
      <main id="main">
        <Hero />
        <Tour />
        <Screens />
        <YouVsServer />
        <PartOfPrefill />
        <Pricing />
        <Hosting />
        <Faq />
        <Join />
      </main>
      <Footer />
    </>
  );
}

/* ── helpers ─────────────────────────────────────────────────────── */

function useReveal() {
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("is-in");
            io.unobserve(e.target);
          }
        }),
      { rootMargin: "0px 0px -8% 0px" },
    );
    document.querySelectorAll(".reveal").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

function Container({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto w-full max-w-[1180px] px-5 sm:px-8 ${className}`}>{children}</div>;
}

function H2({ children }: { children: ReactNode }) {
  return <h2 className="text-[28px] leading-tight font-semibold tracking-[-0.025em] sm:text-[32px]">{children}</h2>;
}

/** Notched window with a hard shadow, used for the video and screenshots. */
function Frame({ children, bar = true }: { children: ReactNode; bar?: boolean }) {
  return (
    <div className="hard-shadow">
      <div className="notch bg-ink p-[1px]">
        <div className="notch overflow-hidden bg-paper">
          {bar && (
            <div aria-hidden className="flex h-7 items-center gap-1.5 border-b border-hair bg-side px-3">
              <span className="size-[7px] bg-ink/25" />
              <span className="size-[7px] bg-ink/25" />
              <span className="size-[7px] bg-ink/25" />
            </div>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}

/** The app is on the same host as this page (/login, /signup, ...); in development it is a separate server. */
const APP_URL = (import.meta.env.VITE_APP_URL as string | undefined) ?? (import.meta.env.DEV ? "http://localhost:5181" : "");
/** The app's own sign-in pages use the shared prefill account, so one account opens every app. */
const SIGNUP_URL = `${APP_URL}/signup`;
const LOGIN_URL = `${APP_URL}/login`;
const HOME_URL = "https://prefill.here";

/** The main action: a solid pixel button. */
function GetStarted({ children = "Get started for free", tone = "light", className = "" }: { children?: ReactNode; tone?: "light" | "dark"; className?: string }) {
  const dark = tone === "dark";
  return (
    <span className={`px-btn inline-block ${className}`} style={{ filter: `drop-shadow(2px 2px 0 ${dark ? "var(--color-paper)" : "var(--color-ink)"})` }}>
      <a href={SIGNUP_URL} className={`notch-sm inline-block px-5 py-2.5 text-[14px] font-medium ${dark ? "bg-paper text-ink" : "bg-ink text-paper"}`}>
        {children}
      </a>
    </span>
  );
}

function SignIn({ tone = "light" }: { tone?: "light" | "dark" }) {
  return (
    <a href={LOGIN_URL} className={`text-[14px] font-medium underline decoration-2 underline-offset-4 ${tone === "dark" ? "decoration-paper/30 hover:decoration-paper" : "decoration-hair hover:decoration-ink"}`}>
      Sign in with prefill
    </a>
  );
}

/* ── header ──────────────────────────────────────────────────────── */

const REPO_URL = "https://github.com/sahil0x01/prefill-notes";

function GitHubIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

function Logo() {
  return (
    <span className="flex items-center gap-2">
      <a href={HOME_URL} className="flex items-center gap-2" aria-label="prefill home">
        <img src="/favicon.svg" alt="" width={20} height={20} className="[image-rendering:pixelated]" />
        <span className="text-[16px] font-semibold tracking-tight">prefill</span>
      </a>
      <span aria-current="page" className="text-[16px] font-semibold tracking-tight text-muted transition-colors duration-100 hover:text-ink">
        Notes
      </span>
    </span>
  );
}

function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-hair bg-paper/90 backdrop-blur-sm">
      <Container className="flex h-14 items-center justify-between gap-6">
        <Logo />
        <div className="flex items-center gap-6">
          <nav aria-label="Sections" className="hidden items-center gap-6 md:flex">
            <a href="#pricing" className="text-[13px] text-muted transition-colors duration-100 hover:text-ink">
              Pricing
            </a>
            <a href="#hosting" className="text-[13px] text-muted transition-colors duration-100 hover:text-ink">
              Self-hosting
            </a>
            <a href="#faq" className="text-[13px] text-muted transition-colors duration-100 hover:text-ink">
              FAQ
            </a>
          </nav>
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            aria-label="Source code on GitHub"
            title="Source code on GitHub"
            className="notch-sm grid size-8 place-items-center text-ink transition-colors duration-100 hover:bg-side"
          >
            <GitHubIcon />
          </a>
          <a href={LOGIN_URL} className="hidden text-[13px] text-muted transition-colors duration-100 hover:text-ink sm:inline">
            Sign in
          </a>
          <span className="px-btn" style={{ filter: "drop-shadow(2px 2px 0 var(--color-ink))" }}>
            <a href={SIGNUP_URL} className="notch-sm inline-block bg-ink px-3.5 py-1.5 text-[13px] font-medium text-paper">
              Get started free
            </a>
          </span>
        </div>
      </Container>
    </header>
  );
}

/* ── hero ────────────────────────────────────────────────────────── */

function DemoVideo() {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      v.pause();
      v.controls = true;
    } else {
      v.play().catch(() => (v.controls = true));
    }
  }, []);
  return (
    <video
      ref={ref}
      className="block aspect-[16/9] w-full bg-paper"
      poster="/demo/hero-poster.jpg"
      muted
      loop
      playsInline
      preload="metadata"
      aria-label="prefill Notes in use: writing a page, drawing a diagram and embedding it in the page, highlighting a PDF, searching, switching themes, and the same notes as the server sees them"
    >
      <source src="/demo/hero.webm" type="video/webm" />
      <source src="/demo/hero.mp4" type="video/mp4" />
    </video>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden border-b border-hair">
      <div aria-hidden className="dot-grid absolute inset-0 [mask-image:linear-gradient(to_bottom,black,transparent_60%)]" />
      <Container className="relative pt-16 pb-20 sm:pt-24 sm:pb-28">
        <div className="mx-auto flex max-w-[640px] flex-col items-center text-center">
          <h1 className="text-[44px] leading-[1.04] font-semibold tracking-[-0.035em] text-balance sm:text-[64px]">
            Notes the server can't read.
          </h1>
          <p className="mt-5 max-w-[480px] text-[18px] leading-[1.6] text-pretty text-muted">
            Encrypted in your browser before they're saved. Open source, and free to self-host.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
            <GetStarted />
            <SignIn />
          </div>
          <p className="mt-4 max-w-[420px] text-[13px] text-muted">Free up to 100 MB. Uses your prefill account, so Journal and Tasks open with it too.</p>
        </div>
        <div className="mx-auto mt-14 max-w-[1080px] sm:mt-20">
          <Frame>
            <DemoVideo />
          </Frame>
        </div>
      </Container>
    </section>
  );
}

/* ── tour ────────────────────────────────────────────────────────── */

/** Where each part of the recorded tour starts, in seconds. */
const CHAPTERS: { t: number; title: string }[] = [
  { t: 0, title: "The landing page" },
  { t: 14.1, title: "Sign up" },
  { t: 22.3, title: "Recovery key" },
  { t: 33.2, title: "Folders and tabs" },
  { t: 39.6, title: "Writing" },
  { t: 61.4, title: "Links and backlinks" },
  { t: 65.1, title: "Split panes" },
  { t: 74.1, title: "Drawings" },
  { t: 106.8, title: "Embedding a drawing" },
  { t: 114.9, title: "PDFs and highlights" },
  { t: 130.5, title: "Search" },
  { t: 139.4, title: "Themes" },
  { t: 154.0, title: "What the server stores" },
  { t: 161.1, title: "Locked on reload" },
  { t: 166.4, title: "Account and security" },
];

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function Tour() {
  const ref = useRef<HTMLVideoElement>(null);
  const [now, setNow] = useState(0);
  const current = CHAPTERS.reduce((at, c, i) => (now >= c.t - 0.05 ? i : at), 0);
  const jump = (t: number) => {
    const v = ref.current;
    if (!v) return;
    v.currentTime = t;
    void v.play().catch(() => {});
  };
  return (
    <section id="tour" className="border-b border-hair py-20 sm:py-28">
      <Container>
        <div className="reveal mb-10 max-w-[620px]">
          <H2>A three-minute tour.</H2>
          <p className="mt-4 text-[17px] leading-[1.6] text-pretty text-muted">
            The real app, recorded as is: sign up, write, link, draw, read a PDF, search, and see what the server actually stores.
          </p>
        </div>
        <div className="reveal grid items-start gap-8 lg:grid-cols-[1fr_250px]">
          <Frame>
            <video
              ref={ref}
              className="block aspect-[16/9] w-full bg-paper"
              poster="/demo/walkthrough-poster.jpg"
              controls
              playsInline
              preload="none"
              onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
              aria-label="A recorded tour of prefill Notes"
            >
              <source src="/demo/walkthrough.webm" type="video/webm" />
              <source src="/demo/walkthrough.mp4" type="video/mp4" />
            </video>
          </Frame>
          <ol aria-label="Chapters" className="grid grid-cols-2 gap-x-4 sm:grid-cols-3 lg:grid-cols-1">
            {CHAPTERS.map((c, i) => (
              <li key={c.t}>
                <button
                  type="button"
                  onClick={() => jump(c.t)}
                  aria-current={i === current ? "step" : undefined}
                  className={`flex w-full items-baseline gap-3 border-l-2 py-1.5 pl-3 text-left text-[14px] transition-colors ${
                    i === current ? "border-ink font-medium text-ink" : "border-hair text-muted hover:border-ink hover:text-ink"
                  }`}
                >
                  <span className="w-9 shrink-0 font-mono text-[12px] tabular-nums opacity-70">{clock(c.t)}</span>
                  <span>{c.title}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </Container>
    </section>
  );
}

/* ── screens ─────────────────────────────────────────────────────── */

function Shot({ src, alt, caption }: { src: string; alt: string; caption: string }) {
  return (
    <figure className="reveal">
      <Frame bar={false}>
        <img src={src} alt={alt} loading="lazy" width={1600} height={900} className="block h-auto w-full" />
      </Frame>
      <figcaption className="mt-4 text-[15px] font-medium">{caption}</figcaption>
    </figure>
  );
}

function Screens() {
  return (
    <section className="border-b border-hair bg-side py-20 sm:py-28">
      <Container>
        <div className="reveal mb-12">
          <H2>Text, drawings and search.</H2>
        </div>
        <div className="grid gap-x-8 gap-y-12 md:grid-cols-3">
          <Shot
            src="/demo/shot-embed.jpg"
            alt="A page called Launch plan with a to-do list and a live signup-flow drawing embedded under it"
            caption="Drawings embedded inside pages"
          />
          <Shot
            src="/demo/shot-drawing.jpg"
            alt="A drawing with three boxes joined by arrows and a yellow sticky note"
            caption="Drawings for diagrams and sketches"
          />
          <Shot
            src="/demo/shot-pdf.jpg"
            alt="A PDF open in the reader with two passages highlighted in yellow and blue"
            caption="PDFs you can read and highlight"
          />
        </div>
      </Container>
    </section>
  );
}

/* ── you vs server ───────────────────────────────────────────────── */

function YouVsServer() {
  const steps = [
    "Your password makes the key, in your browser.",
    "Pages are encrypted before they're uploaded.",
    "The server only ever gets the encrypted copy.",
  ];
  return (
    <section className="border-b border-hair py-20 sm:py-28">
      <Container className="grid items-center gap-12 lg:grid-cols-[1fr_1.1fr] lg:gap-16">
        <div className="reveal">
          <H2>What the server sees</H2>
          <ol className="mt-8 space-y-5">
            {steps.map((s, i) => (
              <li key={s} className="flex items-baseline gap-4 text-[17px] leading-[1.5]">
                <span className="font-mono text-[13px] text-muted">{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
        </div>
        <div className="reveal">
          <EncryptDemo />
        </div>
      </Container>
    </section>
  );
}

/* ── hosting ─────────────────────────────────────────────────────── */

/* ── part of prefill ─────────────────────────────────────────────── */

const SUITE: { name: string; host: string; here?: boolean }[] = [
  { name: "Notes", host: "prefill.here/notes", here: true },
  { name: "Journal", host: "prefill.here/journal" },
  { name: "Tasks", host: "prefill.here/tasks" },
];

function PartOfPrefill() {
  return (
    <section id="prefill" className="border-b border-hair py-20 sm:py-28">
      <Container className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
        <div className="reveal">
          <H2>Part of prefill</H2>
          <p className="mt-3 max-w-[440px] text-[16px] leading-[1.6] text-muted">
            Your prefill account opens every prefill app. One password, one key, and the same lock on everything.
          </p>
          <a
            href={HOME_URL}
            className="mt-6 inline-block text-[14px] font-medium underline decoration-hair decoration-2 underline-offset-4 hover:decoration-ink"
          >
            See all prefill apps
          </a>
        </div>
        <ul className="reveal grid gap-4 sm:grid-cols-3">
          {SUITE.map((app) => (
            <li key={app.name} className={`notch flex p-[1px] ${app.here ? "bg-ink" : "bg-hair"}`}>
              <a
                href={app.here ? undefined : `https://${app.host}`}
                aria-current={app.here ? "page" : undefined}
                className={`notch flex w-full flex-col gap-1 p-5 ${app.here ? "bg-paper" : "bg-side hover:bg-paper"}`}
              >
                <span className="text-[20px] font-semibold tracking-[-0.02em]">{app.name}</span>
                <span className="font-mono text-[12px] text-muted">{app.host}</span>
              </a>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

/* ── pricing ─────────────────────────────────────────────────────── */

type Tier = {
  name: string;
  storage: string;
  /** Whole dollars, or null while the price isn't set. */
  monthly: number | null;
  yearly: number | null;
  note: string;
};

// Keep in step with the `plans` table in prefill-accounts (apps/accounts-api/migrations), which
// bills every prefill app. Polar's two products charge these amounts.
export const TIERS: Tier[] = [
  { name: "Free", storage: "100 MB", monthly: 0, yearly: 0, note: "Plenty for text. Every feature included." },
  { name: "prefill", storage: "100 GB", monthly: 5, yearly: 50, note: "For images, PDFs, canvases and a whole archive of attachments." },
];

function Price({ tier, yearly }: { tier: Tier; yearly: boolean }) {
  if (tier.monthly === 0) {
    return (
      <p className="mt-5 flex items-baseline gap-1.5">
        <span className="text-[36px] leading-none font-semibold tracking-tight">$0</span>
        <span className="text-[14px] text-muted">forever</span>
      </p>
    );
  }
  if (tier.monthly === null || tier.yearly === null) {
    return (
      <p className="mt-5">
        <span className="block text-[20px] leading-[36px] font-semibold tracking-tight">Price coming soon</span>
        <span className="mt-1.5 block min-h-5 text-[13px] text-muted">monthly or yearly</span>
      </p>
    );
  }
  const perMonth = yearly ? tier.yearly / 12 : tier.monthly;
  return (
    <p className="mt-5">
      <span className="flex items-baseline gap-1.5">
        <span className="text-[36px] leading-none font-semibold tracking-tight">${Number.isInteger(perMonth) ? perMonth : perMonth.toFixed(2)}</span>
        <span className="text-[14px] text-muted">/ month</span>
      </span>
      <span className="mt-1.5 block min-h-5 text-[13px] text-muted">
        {yearly ? `$${tier.yearly} billed yearly, 2 months free` : "billed monthly"}
      </span>
    </p>
  );
}

function Pricing() {
  const [yearly, setYearly] = useState(true);
  return (
    <section id="pricing" className="border-b border-hair py-20 sm:py-28">
      <Container>
        <div className="reveal flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <H2>One plan for every prefill app</H2>
            <p className="mt-3 max-w-[480px] text-[16px] leading-[1.6] text-muted">
              Every plan has every feature and covers Notes, Journal, Tasks, Drive, Docs and Sheets, with storage shared between them. You manage it in your prefill account.
            </p>
          </div>
          <div role="group" aria-label="Billing period" className="notch-sm flex self-start bg-hair p-[1px] sm:self-auto">
            {[
              { value: true, label: "Yearly" },
              { value: false, label: "Monthly" },
            ].map(({ value, label }) => (
              <button
                key={label}
                aria-pressed={yearly === value}
                onClick={() => setYearly(value)}
                className={`notch-sm px-4 py-1.5 text-[13px] transition-colors duration-100 ${
                  yearly === value ? "bg-ink text-paper" : "bg-paper text-muted hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-10 grid gap-6 md:grid-cols-2">
          {TIERS.map((tier) => (
            <div key={tier.name} className="reveal notch flex bg-ink p-[1px]">
              <div className="notch flex flex-1 flex-col bg-paper p-7">
                <p className="text-[15px] font-semibold">{tier.name}</p>
                <Price tier={tier} yearly={yearly} />
                <p className="mt-6 border-t border-hair pt-5 font-mono text-[13px]">{tier.storage} of storage</p>
                <p className="mt-2 text-[14px] leading-[1.55] text-muted">{tier.note}</p>
                <a href={SIGNUP_URL} className="mt-7 self-start text-[14px] font-medium underline decoration-hair decoration-2 underline-offset-4 hover:decoration-ink">
                  {tier.monthly === 0 ? "Get started free" : "Start free, upgrade later"}
                </a>
              </div>
            </div>
          ))}
        </div>
        <p className="reveal mt-6 text-[13px] leading-[1.6] text-muted">
          Prices in US dollars. If you go over your storage you can still read, export and
          delete everything; you just can't add more until you upgrade or free up space. If a
          paid plan ends with more stored than the free plan holds, attached files are deleted
          after 60 days and email warnings. Text is kept.
        </p>
      </Container>
    </section>
  );
}

function Hosting() {
  return (
    <section id="hosting" className="border-b border-hair py-20 sm:py-28">
      <Container className="grid items-center gap-8 md:grid-cols-[1fr_1.2fr]">
        <div className="reveal">
          <H2>Or host it yourself</H2>
          <p className="mt-3 max-w-[420px] text-[16px] leading-[1.6] text-muted">
            The same code runs on your own server, with no storage limit and no fee.
          </p>
        </div>
        <div className="reveal notch bg-ink p-[1px]">
          <div className="notch flex h-full flex-col bg-ink p-7 text-paper sm:p-9">
            <p className="text-[22px] font-semibold tracking-tight">Free and MIT licensed</p>
            <p className="mt-1 text-[15px] text-paper/60">
              <a href={REPO_URL} target="_blank" rel="noreferrer" className="underline decoration-paper/30 underline-offset-4 hover:decoration-paper">
                Code on GitHub
              </a>
            </p>
            <pre className="mt-8 border-t border-paper/15 pt-6 font-mono text-[14px]">
              <span className="text-paper/45">$ </span>docker compose up -d
              <span aria-hidden className="block-cursor ml-2" />
            </pre>
          </div>
        </div>
      </Container>
    </section>
  );
}

/* ── faq ─────────────────────────────────────────────────────────── */

export const FAQ: [string, string][] = [
  ["What is prefill Notes?", "prefill Notes is an open-source notes app for pages, drawings and PDFs. Everything is encrypted in your browser before it's saved, so the server can't read it."],
  ["Can you read my notes?", "No. Your prefill password makes the key in your browser, and it is never sent to us. That holds for every prefill app."],
  ["Do I need a separate account for each app?", "No. One prefill account works in Notes, Journal and every app that comes next."],
  ["If I already use Journal, can I use it for Notes?", "Yes. Sign in with the same prefill account. Your notebooks start empty and are encrypted with your key."],
  ["What if I forget my password?", "Use the recovery key you get at signup. Lose both and the notes can't be decrypted."],
  ["What does it cost?", "Hosted prefill is free for up to 100 MB, with every feature included. The paid prefill plan gives 100 GB for $5 a month or $50 a year. One plan covers every prefill app, and you manage it from the account page in any of them. Self-hosting is free with no limit."],
  ["Can I share a notebook?", "Not in the first version."],
  ["Is it open?", "Yes. Make a free account and start writing; there is no waitlist."],
];

function Faq() {
  return (
    <section id="faq" className="border-b border-hair py-20 sm:py-28">
      <Container className="grid gap-8 md:grid-cols-[1fr_1.6fr]">
        <div className="reveal">
          <H2>Questions</H2>
        </div>
        <div className="reveal border-t border-ink">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group border-b border-hair">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-4 text-[16px] font-medium [&::-webkit-details-marker]:hidden">
                {q}
                <span aria-hidden className="font-mono text-[16px] text-muted group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="pb-5 text-[15px] leading-[1.65] text-muted">{a}</p>
            </details>
          ))}
        </div>
      </Container>
    </section>
  );
}

/* ── join + footer ───────────────────────────────────────────────── */

function Join() {
  return (
    <section id="join" className="bg-ink py-20 text-paper sm:py-28">
      <Container className="flex flex-col items-center text-center">
        <H2>Start writing in private</H2>
        <p className="mt-3 text-[16px] text-paper/60">A free prefill account takes a minute. Your password never leaves your browser.</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
          <GetStarted tone="dark" />
          <SignIn tone="dark" />
        </div>
      </Container>
    </section>
  );
}

function Footer() {
  return (
    <footer className="py-10">
      <Container className="flex flex-col gap-3 text-[13px] text-muted sm:flex-row sm:items-center sm:justify-between">
        <Logo />
        <nav aria-label="prefill apps" className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span aria-current="page" className="text-ink">Notes</span>
          <a href="https://prefill.here/journal" className="transition-colors duration-100 hover:text-ink">Journal</a>
          <a href="https://prefill.here/tasks" className="transition-colors duration-100 hover:text-ink">Tasks</a>
          <a href={HOME_URL} className="transition-colors duration-100 hover:text-ink">All apps</a>
        </nav>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="flex items-center gap-2 transition-colors duration-100 hover:text-ink">
            <GitHubIcon size={15} />
            Source on GitHub
          </a>
          <p>No cookies. Visits are counted with our own analytics.</p>
        </div>
      </Container>
    </footer>
  );
}
