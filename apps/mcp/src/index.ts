/**
 * The MCP Worker (docs/architecture.md, "MCP"; decision 179): the remote MCP server and its OAuth
 * authorisation server, on their own host. It holds OAuth clients, grants and tokens (`OAUTH_KV`)
 * and no library data: it reads and adds to the library through the `LIBRARY` Service Binding to
 * the API Worker's `AssistantService`.
 */
import type { Health } from "@library/schema";
import { routeOAuth } from "./oauth";

export async function handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname === "/health" && request.method === "GET")
    return Response.json({
      status: "ok",
      commit: env.COMMIT,
      environment: env.ENVIRONMENT as Health["environment"],
    } satisfies Health);
  return (
    (await routeOAuth(request, env, ctx)) ?? Response.json({ error: "not found" }, { status: 404 })
  );
}

export default { fetch: handle } satisfies ExportedHandler<Env>;
