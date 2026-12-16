import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, errorMessage, type Me, type OwnerShare } from "../api";
import { BASE } from "../base";
import { vault } from "../crypto/client";
import { Modal } from "./Modal";
import { buildSharePayload, shareUrl } from "./share";
import type { Item } from "./storage";

function message(e: unknown): string {
  if (e instanceof ApiError) return errorMessage(e);
  if (e instanceof Error && e.message === "share_key") return "Couldn't unlock this share link. Reload and try again.";
  if (e instanceof Error && e.message) return e.message;
  return "Something went wrong. Try again.";
}

type Mode = "public" | "accounts";

export function ShareDialog({ item, me, onClose }: { item: Item; me: Me; onClose: () => void }) {
  const [loading, setLoading] = useState(true);
  const [share, setShare] = useState<OwnerShare | null>(null);
  const [key, setKey] = useState("");
  const [mode, setMode] = useState<Mode>("public");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [email, setEmail] = useState("");
  const [confirmStop, setConfirmStop] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const existing = await api.ownerShare(item.id);
        if (!alive) return;
        if (existing) {
          const rawKey = await vault.ownerShareKey(item.id, existing.owner_key).catch(() => "");
          if (!alive) return;
          setShare(existing);
          setKey(rawKey);
          setMode(existing.public ? "public" : "accounts");
        }
      } catch (e) {
        if (alive) setError(message(e));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [item.id]);

  const link = share ? shareUrl(BASE, share.token, mode === "public", key) : "";

  async function create() {
    if (busy) return;
    setBusy("create");
    setError("");
    setNotice("");
    try {
      const payload = await buildSharePayload(item);
      const made = await vault.createShare(item.id, payload);
      const created = await api.createShare({
        token: made.token,
        item_id: item.id,
        public: mode === "public",
        owner_key: made.ownerKey,
        ciphertext: made.ciphertext,
      });
      setShare(created);
      setKey(made.key);
      setNotice("View-only link created.");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy("");
    }
  }

  async function changeMode(next: Mode) {
    if (busy || next === mode) return;
    if (!share) {
      setMode(next);
      setNotice("");
      return;
    }
    setBusy("mode");
    setError("");
    setNotice("");
    try {
      const updated = await api.updateShare(share.id, { public: next === "public" });
      setShare(updated);
      setMode(next);
      setNotice(next === "public" ? "Anyone with the link can now view." : "Only people you add can now view.");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy("");
    }
  }

  async function updateSnapshot() {
    if (!share || busy) return;
    setBusy("update");
    setError("");
    setNotice("");
    try {
      const payload = await buildSharePayload(item);
      const ciphertext = await vault.updateShare(item.id, share.owner_key, share.token, payload);
      const updated = await api.updateShare(share.id, { ciphertext });
      setShare(updated);
      setNotice("Shared view updated to the latest version.");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy("");
    }
  }

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setNotice("Link copied.");
    } catch {
      setNotice("Select the link and copy it.");
    }
  }

  async function addPerson(e: FormEvent) {
    e.preventDefault();
    if (!share || busy) return;
    const target = email.trim().toLowerCase();
    if (!target) return;
    setBusy("grant");
    setError("");
    setNotice("");
    try {
      const person = await api.lookupAccount(target);
      if (person.id === me.user.id) throw new Error("That's you — you already own this item.");
      const wrapped = await vault.wrapShareKey(item.id, share.owner_key, person.public_key);
      const grant = await api.addShareGrant(share.id, person.id, target, wrapped);
      setShare({ ...share, grants: [...share.grants.filter((g) => g.user_id !== grant.user_id), grant] });
      setEmail("");
      setNotice(`Added ${target}. Send them the link above; they'll sign in with that email.`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "account_not_found")
        setError("No prefill account uses that email yet. They need to create an account first.");
      else setError(message(e));
    } finally {
      setBusy("");
    }
  }

  async function removePerson(userId: string) {
    if (!share || busy) return;
    setBusy("grant:" + userId);
    setError("");
    setNotice("");
    try {
      await api.removeShareGrant(share.id, userId);
      setShare({ ...share, grants: share.grants.filter((g) => g.user_id !== userId) });
      setNotice("Access removed for that account.");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy("");
    }
  }

  async function stopSharing() {
    if (!share || busy) return;
    setBusy("stop");
    setError("");
    setNotice("");
    try {
      await api.deleteShare(share.id);
      setShare(null);
      setKey("");
      setConfirmStop(false);
      setNotice("Sharing turned off. The link no longer works.");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <Modal close={onClose} label="Share view-only link">
      <div className="share-dialog">
        <h2>Share “{item.data.name || "Untitled"}”</h2>
        <p className="share-sub">View only. People with the link can read and download a copy, but can't edit it or see your other files.</p>
        {error && (
          <p className="share-error" role="alert">
            {error}
          </p>
        )}
        {loading ? (
          <p className="share-note">Checking sharing…</p>
        ) : (
          <>
            <div className="share-access" role="radiogroup" aria-label="Who can view">
              <button
                type="button"
                role="radio"
                aria-checked={mode === "public"}
                data-on={mode === "public"}
                disabled={!!busy}
                onClick={() => void changeMode("public")}
              >
                <b>Anyone with the link</b>
                <span>No account needed. The key stays in the link and never reaches the server.</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={mode === "accounts"}
                data-on={mode === "accounts"}
                disabled={!!busy}
                onClick={() => void changeMode("accounts")}
              >
                <b>Only people I add</b>
                <span>They must sign in to their prefill account to view it.</span>
              </button>
            </div>

            {!share ? (
              <div className="share-create">
                <button type="button" className="solid" disabled={!!busy} onClick={() => void create()}>
                  {busy === "create" ? "Preparing link…" : "Create view-only link"}
                </button>
                <p className="share-note">
                  {mode === "public"
                    ? "Anyone who gets the full link can view this snapshot."
                    : "After creating the link, add the people who should be able to view it."}
                </p>
              </div>
            ) : (
              <>
                <div className="share-link-block">
                  <label htmlFor="share-link">Share link</label>
                  <div className="share-link-row">
                    <input id="share-link" aria-label="Share link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
                    <button type="button" className="solid" onClick={() => void copyLink()}>
                      Copy link
                    </button>
                  </div>
                  <p className="share-note">
                    {mode === "public"
                      ? "Anyone with this link can view. The key after # is never sent to the server."
                      : share.grants.length
                        ? "Send this link to the people listed below. They'll sign in with the email you added."
                        : "Add at least one person below, or the link won't open for anyone."}
                  </p>
                </div>

                <p className="share-note">Shared view is a snapshot. Update it after you edit.</p>
                <div className="share-row-actions">
                  <button
                    type="button"
                    title="Refresh the shared view with your latest edits"
                    disabled={!!busy}
                    onClick={() => void updateSnapshot()}
                  >
                    {busy === "update" ? "Updating…" : "Update shared view"}
                  </button>
                  {!confirmStop ? (
                    <button type="button" className="danger" disabled={!!busy} onClick={() => setConfirmStop(true)}>
                      Stop sharing
                    </button>
                  ) : null}
                </div>
                {confirmStop && (
                  <div className="share-confirm" role="alert">
                    <p>Stop sharing this link? Anyone who already saved a copy keeps it.</p>
                    <div className="share-row-actions">
                      <button type="button" className="danger solid" disabled={busy === "stop"} onClick={() => void stopSharing()}>
                        {busy === "stop" ? "Stopping…" : "Yes, stop sharing"}
                      </button>
                      <button type="button" onClick={() => setConfirmStop(false)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <section className="share-people" aria-labelledby="share-people-h">
                  <h3 id="share-people-h">People with access</h3>
                  {share.grants.length === 0 ? (
                    <p className="share-note">No one added yet.</p>
                  ) : (
                    <ul>
                      {share.grants.map((g) => (
                        <li key={g.user_id}>
                          <span>{g.email}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${g.email}`}
                            disabled={!!busy}
                            onClick={() => void removePerson(g.user_id)}
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <form className="share-add-form" onSubmit={addPerson}>
                    <input
                      type="email"
                      aria-label="Email address of person to add"
                      placeholder="name@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                    <button type="submit" disabled={!!busy || !email.trim()}>
                      {busy === "grant" ? "Adding…" : "Add person"}
                    </button>
                  </form>
                </section>
              </>
            )}
            <p className="share-notice" role="status" aria-live="polite">
              {notice}
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
