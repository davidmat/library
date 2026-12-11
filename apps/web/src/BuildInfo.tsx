import type { Health } from "@library/schema";
import { useEffect, useState } from "react";
import type { Api } from "./api";
import { UpdateLine } from "./UpdateNotice";

type ApiState = { kind: "loading" } | { kind: "ok"; health: Health } | { kind: "error" };

/** Shows the web app's own commit and the commit the API reports on `GET /health`. */
export function BuildInfo({
  api: client,
  webCommit,
}: {
  api: Pick<Api, "health">;
  webCommit: string;
}) {
  const [api, setApi] = useState<ApiState>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    client
      .health()
      .then((health) => {
        if (!cancelled) setApi({ kind: "ok", health });
      })
      .catch(() => {
        if (!cancelled) setApi({ kind: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [client]);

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
      <UpdateLine />
    </dl>
  );
}
