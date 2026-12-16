import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { api, ApiError, errorMessage, type Me } from "../api";
import { appPath } from "../base";
import { vault } from "../crypto/client";
import { formatBytes } from "../format";
import { fileKind } from "../notes/files";
import { AuthPage } from "../ui";
import { AppGlyph } from "../AppMenu";
import { Login } from "../screens/Login";
import { Signup } from "../screens/Signup";
import { Unlock } from "../screens/Unlock";
import { base64ToBytes, type SharePayload } from "./share";
import "./suite.css";

const DocsView = lazy(() => import("./Docs").then((m) => ({ default: m.DocsView })));
const SheetsView = lazy(() => import("./Sheets").then((m) => ({ default: m.SheetsView })));

type Stage = "loading" | "login" | "signup" | "unlock" | "not_shared" | "owner" | "error" | "ready";

function SharedFile({ payload }: { payload: Extract<SharePayload, { kind: "file" }> }) {
  const raw = useMemo(() => base64ToBytes(payload.data), [payload.data]);
  const [url, setUrl] = useState("");
  const [text, setText] = useState<string | null>(null);
  const kind = fileKind(payload.mime, payload.name);
  const textual =
    payload.mime.startsWith("text/") || /\.(md|markdown|txt|csv|json|log)$/i.test(payload.name);
  useEffect(() => {
    const blob = new Blob([raw as BlobPart], { type: payload.mime || "application/octet-stream" });
    const next = URL.createObjectURL(blob);
    setUrl(next);
    if (textual) void blob.text().then(setText, () => setText(""));
    return () => URL.revokeObjectURL(next);
  }, [raw, payload.mime, textual]);
  return (
    <section className="share-file" aria-label={payload.name}>
      <div className="share-file-head">
        <div>
          <h1>{payload.name}</h1>
          <p className="share-note">
            {payload.mime || "File"} · {formatBytes(payload.size)}
          </p>
        </div>
        {url && (
          <a className="nbtn share-download" href={url} download={payload.name} aria-label={`Download ${payload.name}`}>
            Download
          </a>
        )}
      </div>
      <div className="share-file-body">
        {!url ? (
          <p role="status">Opening file…</p>
        ) : kind === "image" ? (
          <img src={url} alt={payload.name} />
        ) : kind === "video" ? (
          <video controls src={url} aria-label={payload.name} />
        ) : kind === "audio" ? (
          <audio controls src={url} aria-label={payload.name} />
        ) : kind === "pdf" ? (
          <iframe className="share-pdf" src={url} title={payload.name} />
        ) : textual ? (
          <pre className="share-text">{text ?? ""}</pre>
        ) : (
          <p className="share-note">A preview isn't available for this type. Download the file to open it.</p>
        )}
      </div>
    </section>
  );
}

export function ShareView({ token }: { token: string }) {
  const [stage, setStage] = useState<Stage>("loading");
  const [me, setMe] = useState<Me | null>(null);
  const [payload, setPayload] = useState<SharePayload | null>(null);
  const [privateView, setPrivateView] = useState(false);
  const [error, setError] = useState("");

  async function resolve() {
    setError("");
    setStage("loading");
    try {
      const res = await api.sharedItem(token);
      if (res.public) {
        const key = new URLSearchParams(location.hash.replace(/^#/, "")).get("k") || "";
        if (!key) {
          setStage("error");
          setError("This link is missing its decryption key. Ask the sender for the full link, including the part after #.");
          return;
        }
        if (!res.ciphertext) throw new Error("empty share");
        try {
          const data = (await vault.openPublicShare(token, key, res.ciphertext)) as SharePayload;
          setPayload(data);
          setPrivateView(false);
          setStage("ready");
        } catch {
          setStage("error");
          setError("This link's decryption key is invalid, or the shared copy changed. Ask the sender for a fresh link.");
        }
        return;
      }
      if (res.owner) {
        setStage("owner");
        return;
      }
      if (res.wrapped_key && res.ciphertext) {
        const current = await api.me();
        if (!current) {
          setStage("login");
          return;
        }
        setMe(current);
        if (!(await vault.isUnlocked())) {
          setStage("unlock");
          return;
        }
        try {
          const data = (await vault.openAccountShare(
            current.keys.wrapped_private_key,
            current.keys.public_key,
            res.wrapped_key,
            token,
            res.ciphertext,
          )) as SharePayload;
          setPayload(data);
          setPrivateView(true);
          setStage("ready");
        } catch {
          setStage("error");
          setError("Couldn't decrypt this shared item with your account.");
        }
        return;
      }
      setStage("error");
      setError("This shared link didn't return anything.");
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "sign_in_required") {
          setStage("login");
          return;
        }
        if (e.code === "not_shared") {
          const current = await api.me().catch(() => null);
          setMe(current);
          setStage("not_shared");
          return;
        }
        setStage("error");
        setError(errorMessage(e));
        return;
      }
      setStage("error");
      setError(e instanceof Error && e.message ? e.message : "Couldn't open this shared link.");
    }
  }

  useEffect(() => {
    void resolve();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (stage === "loading")
    return (
      <main className="grid min-h-dvh place-items-center px-4 text-center text-[14px] text-muted" role="status">
        Opening shared link…
      </main>
    );

  if (stage === "login")
    return (
      <Login
        onDone={(current) => {
          setMe(current);
          void resolve();
        }}
        goSignup={() => setStage("signup")}
        goRecover={() => window.location.assign(appPath("/recover"))}
      />
    );

  if (stage === "signup")
    return (
      <Signup
        onDone={(current) => {
          setMe(current);
          void resolve();
        }}
        goLogin={() => setStage("login")}
      />
    );

  if (stage === "unlock")
    return (
      <Unlock
        me={me!}
        onDone={() => void resolve()}
        onLogout={() => {
          void vault.lock();
          void api.logout().catch(() => {});
          setMe(null);
          setStage("login");
        }}
      />
    );

  if (stage === "owner")
    return (
      <AuthPage title="This is your shared link" subtitle="Open prefill to edit the item or change who can view it.">
        <a className="action primary flex min-h-10 items-center justify-center" href={appPath("/")}>
          Open prefill
        </a>
      </AuthPage>
    );

  if (stage === "not_shared")
    return (
      <AuthPage
        title="This item is shared privately"
        subtitle={
          me ? (
            <>
              You're signed in as <span className="font-medium text-ink">{me.user.email}</span>. Ask the owner to add that
              email, or switch to the account it was shared with.
            </>
          ) : (
            "Sign in with the account the owner added to view this item."
          )
        }
      >
        <div className="flex flex-col gap-3">
          <button
            type="button"
            className="action primary min-h-10"
            onClick={() => {
              void vault.lock();
              void api.logout().catch(() => {});
              setMe(null);
              setStage("login");
            }}
          >
            Use another account
          </button>
          <a className="action flex min-h-10 items-center justify-center" href={appPath("/")}>
            Open prefill
          </a>
        </div>
      </AuthPage>
    );

  if (stage === "error" || !payload)
    return (
      <AuthPage title="This shared link isn't available" subtitle={error || "It may have been turned off by its owner."}>
        <div className="flex flex-col gap-3">
          <a className="action primary flex min-h-10 items-center justify-center" href={appPath("/")}>
            Open prefill
          </a>
        </div>
      </AuthPage>
    );

  const appName = payload.kind === "docs" ? "Docs" : payload.kind === "sheets" ? "Sheets" : "Drive";
  const glyph = payload.kind === "docs" ? "docs" : payload.kind === "sheets" ? "sheets" : "drive";
  return (
    <main className="suite share-page">
      <header className="mast share-mast">
        <span className="share-brand">
          <AppGlyph id={glyph} />
          <span>prefill {appName}</span>
        </span>
        <span className="view-badge">View only</span>
        <span className="share-spacer" />
        {privateView && me ? <span className="share-who">{me.user.email}</span> : null}
        <a className="share-home" href={appPath("/")}>
          {privateView ? "Open prefill" : "Create your own"}
        </a>
      </header>
      {payload.kind === "docs" && (
        <Suspense fallback={<p role="status" className="p-6 text-muted">Opening document…</p>}>
          <DocsView data={payload} />
        </Suspense>
      )}
      {payload.kind === "sheets" && (
        <Suspense fallback={<p role="status" className="p-6 text-muted">Opening spreadsheet…</p>}>
          <div className="share-sheet-head">
            <h1>{payload.name}</h1>
          </div>
          <SheetsView data={payload} />
        </Suspense>
      )}
      {payload.kind === "file" && <SharedFile payload={payload} />}
    </main>
  );
}
