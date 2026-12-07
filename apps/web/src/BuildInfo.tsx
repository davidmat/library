import { Health } from "@library/schema";
import { useEffect, useState } from "react";

type ApiState = { kind: "loading" } | { kind: "ok"; health: Health } | { kind: "error" };

/** Shows the web app's own commit and the commit the API reports on `GET /health`. */
export function BuildInfo({ apiUrl, webCommit }: { apiUrl: string; webCommit: string }) {
  const [api, setApi] = useState<ApiState>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    fetch(new URL("/health", apiUrl))
      .then((response) => response.json())
      .then((json) => {
        if (!cancelled) setApi({ kind: "ok", health: Health.parse(json) });
      })
      .catch(() => {
        if (!cancelled) setApi({ kind: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [apiUrl]);

  return (
    <dl>
      <dt>Web app commit</dt>
      <dd data-testid="web-commit">{webCommit}</dd>
      <dt>API commit</dt>
      <dd data-testid="api-commit">
        {api.kind === "loading" && "checking…"}
        {api.kind === "error" && "API unreachable"}
        {api.kind === "ok" && `${api.health.commit} (${api.health.environment})`}
      </dd>
    </dl>
  );
}
