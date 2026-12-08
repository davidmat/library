import type { Me } from "@library/schema";
import { useEffect, useState } from "react";
import type { Api } from "./api";
import { config } from "./config";
import { Library, type LibraryView } from "./Library";

/**
 * Where to go after signing in, from `?continue=`: only the API's sign-in hand-off, which takes the
 * owner back to the consent page of the MCP client that asked to connect (decision 183). Anything
 * else is ignored.
 */
export function continueTo(search: string, apiUrl = config.apiUrl): string | null {
  const target = new URLSearchParams(search).get("continue");
  if (!target) return null;
  try {
    const url = new URL(target);
    return url.origin === new URL(apiUrl).origin && url.pathname === "/assistant-sign-in"
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/** Shows the library when signed in, and a passkey sign-in button otherwise. */
export function Home({
  api,
  navigate = (url) => window.location.assign(url),
  view,
}: {
  api: Api;
  navigate?: (url: string) => void;
  /** The Library view to show; read from the address when not given. */
  view?: LibraryView;
}) {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const next = continueTo(window.location.search);

  useEffect(() => {
    api.me().then(setMe, (e: Error) => {
      setMe(null);
      setError(e.message);
    });
  }, [api]);

  // Signed in with somewhere to continue to: back to the app that asked to connect.
  useEffect(() => {
    if (me && next) navigate(next);
  }, [me, next, navigate]);

  if (me === undefined) return <p>Loading…</p>;
  if (me && next) return <p>Signed in. Taking you back to connect your assistant…</p>;
  if (me)
    return <Library api={api} me={me} onSignOut={() => setMe(null)} {...(view ? { view } : {})} />;
  return (
    <section>
      <p>
        {next
          ? "Sign in to connect an assistant to your library."
          : "Sign in with the passkey you created from your invite."}
      </p>
      <button
        type="button"
        onClick={async () => {
          setError(null);
          try {
            setMe(await api.signIn());
            window.dispatchEvent(new Event("library:signed-in"));
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        Sign in with a passkey
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
