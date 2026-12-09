import { type FormEvent, useState } from "react";
import type { Api } from "./api";

/** Reads the invite token from the link's fragment (#invite=…), which never reaches a server. */
export function inviteToken(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, "")).get("invite");
}

export function Register({ api, hash, onDone }: { api: Api; hash: string; onDone: () => void }) {
  const token = inviteToken(hash);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!token) return <p role="alert">This page needs an invite link. Ask the owner for one.</p>;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      await api.register(token, name.trim());
      // The shell loads the account again on this event, as after a sign-in.
      window.dispatchEvent(new Event("library:signed-in"));
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <p className="welcome-line">You have been invited. Create a passkey to make your account.</p>
      <label>
        Your name
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
        />
      </label>
      <button type="submit" className="large" disabled={busy}>
        Create passkey
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
