import type { Me } from "@library/schema";
import { useEffect, useState } from "react";
import type { Api } from "./api";
import { Library } from "./Library";

/** Shows the library when signed in, and a passkey sign-in button otherwise. */
export function Home({ api }: { api: Api }) {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.me().then(setMe, (e: Error) => {
      setMe(null);
      setError(e.message);
    });
  }, [api]);

  if (me === undefined) return <p>Loading…</p>;
  if (me) return <Library api={api} me={me} onSignOut={() => setMe(null)} />;
  return (
    <section>
      <p>Sign in with the passkey you created from your invite.</p>
      <button
        type="button"
        onClick={async () => {
          setError(null);
          try {
            setMe(await api.signIn());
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
