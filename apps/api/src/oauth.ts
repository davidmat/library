/**
 * The identity service as the OAuth authorisation server for MCP clients (docs/architecture.md,
 * "Identity"; decisions 65, 170 and 171), with Workers OAuth Provider 1.x.
 *
 * - The authorisation server's issuer is the API's origin. It serves discovery, the token endpoint
 *   and client registration (Client ID Metadata Documents, and Dynamic Client Registration for
 *   older clients); grants and tokens live in the `OAUTH_KV` namespace, stored as hashes.
 * - `/authorize` is ours: the owner must be signed in to Library (the passkey session on the API
 *   host); if not, the web app signs them in and sends them back. The consent page names the
 *   client, where access goes, and the scopes. Approving binds the grant to that one user.
 * - `/mcp` is the protected resource. Every request needs a token issued for it; the MCP server
 *   then acts only in the library of the user the token was issued to.
 */
import {
  AuthorizationError,
  CimdFetchError,
  type ConsentDescription,
  insufficientScope,
  OAuthAuthorizationServer,
  OAuthResourceServer,
} from "@cloudflare/workers-oauth-provider";
import { parse as parseCookies } from "hono/utils/cookie";
import { SESSION_COOKIE, sessionUser } from "./auth";
import { MCP_PATH, type McpProps, mcpHandler, SCOPES } from "./mcp";

/** Every scope the authorisation server grants. */
const SCOPES_SUPPORTED = [SCOPES.read, SCOPES.write];

const SCOPE_TEXT: Record<string, string> = {
  [SCOPES.read]: "Search and read your library: items, highlights, notes and Collections",
  [SCOPES.write]:
    "Add to your library: save, tag, highlight, add notes and add to Collections. It can never archive, dismiss or delete",
};

interface Servers {
  authorization: OAuthAuthorizationServer<Env>;
  resource: OAuthResourceServer<Env, McpProps>;
}

const servers = new Map<string, Servers>();

/** The MCP server's canonical resource: the URL clients connect to. */
export function mcpResource(env: Pick<Env, "API_ORIGIN">): string {
  return `${env.API_ORIGIN}${MCP_PATH}`;
}

/** The authorisation and resource servers for an environment (both fixed at construction). */
export function oauthServers(env: Env): Servers {
  let found = servers.get(env.API_ORIGIN);
  if (found) return found;
  const issuer = env.API_ORIGIN;
  const resource = mcpResource(env);
  const authorization = new OAuthAuthorizationServer<Env>({
    issuer,
    resources: [resource],
    scopesSupported: SCOPES_SUPPORTED,
    clientRegistrationEndpoint: "/oauth/register",
    clientIdMetadataDocumentEnabled: true,
    // An access token lasts an hour; a grant lives while the client keeps refreshing it, and ends
    // after 30 days unused.
    accessTokenTTL: 3600,
    refreshTokenIdleTTL: 30 * 24 * 3600,
  });
  found = {
    authorization,
    resource: new OAuthResourceServer<Env, McpProps>({
      resourceMetadata: {
        resource,
        authorization_servers: [issuer],
        resource_name: "Library",
      },
      requiredScopes: SCOPES_SUPPORTED,
      validateToken: (env) => (resource, token) =>
        authorization.validateToken<McpProps>(resource, token, env),
      handler: {
        async fetch(request, env, ctx) {
          // Reading needs library:read; each tool that adds asks for library:write itself.
          if (!ctx.auth.scope.includes(SCOPES.read))
            return insufficientScope(ctx.auth, [SCOPES.read]);
          // A removed user's tokens stop working at once.
          const user = await env.DB.prepare(
            "SELECT id FROM users WHERE id = ? AND deleted_at IS NULL",
          )
            .bind(ctx.props.userId)
            .first();
          if (!user)
            return Response.json(
              { error: "invalid_token", error_description: "the account no longer exists" },
              { status: 401 },
            );
          return mcpHandler(env)(request, env, ctx);
        },
      },
    }),
  };
  servers.set(env.API_ORIGIN, found);
  return found;
}

/**
 * Answers OAuth and MCP requests, before the API's own routes (they have their own CORS and
 * origin rules). Returns null for every other path.
 */
export async function routeOAuth(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response | null> {
  const { pathname } = new URL(request.url);
  if (pathname === "/authorize") return authorize(request, env);
  if (pathname === MCP_PATH || pathname.startsWith("/.well-known/oauth-protected-resource"))
    return oauthServers(env).resource.fetch(request, env, ctx);
  if (
    pathname.startsWith("/oauth/") ||
    pathname.startsWith("/.well-known/oauth-authorization-server")
  )
    return oauthServers(env).authorization.fetch(request, env, ctx);
  return null;
}

const html = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function page(title: string, body: string, status = 200, headers = new Headers()): Response {
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  // Nothing on these pages may be framed or run scripts; the consent helpers add their own headers.
  headers.set(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
  );
  headers.set("X-Frame-Options", "DENY");
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${html(title)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:34rem;margin:3rem auto;padding:0 1rem;line-height:1.5}
.box{border:1px solid #ccc;border-radius:8px;padding:1rem;margin:1rem 0}.warn{background:#fff4e5}
button{font:inherit;padding:.5rem 1rem;margin-right:.5rem}</style></head><body>${body}</body></html>`,
    { status, headers },
  );
}

/** What the consent page shows: who asks, where access goes, and what it may do. */
export function consentPage(details: ConsentDescription, handle: string, userName: string): string {
  const name = html(details.clientName);
  const origin = details.clientDomain
    ? `Published by <strong>${html(details.clientDomain)}</strong>.`
    : "This app registered itself, so its name is not verified.";
  const local = details.redirectIsLoopback
    ? `<p class="box warn"><strong>This sends access to an app on your computer.</strong> Continue only if you just started connecting from it.</p>`
    : "";
  const requested = new Set(details.scope.length ? details.scope : SCOPES_SUPPORTED);
  const scopes = SCOPES_SUPPORTED.filter((scope) => requested.has(scope))
    .map((scope) =>
      scope === SCOPES.read
        ? `<li>${html(SCOPE_TEXT[scope] ?? scope)}<input type="hidden" name="scope" value="${html(scope)}"></li>`
        : `<li><label><input type="checkbox" name="scope" value="${html(scope)}" checked> ${html(SCOPE_TEXT[scope] ?? scope)}</label></li>`,
    )
    .join("");
  return `<h1>Connect ${name} to your Library?</h1>
<p>Signed in as <strong>${html(userName)}</strong>. ${origin}</p>
<p>Access will be sent to <strong>${html(details.redirectHost)}</strong>.</p>
${local}
<form method="post" action="/authorize">
<input type="hidden" name="handle" value="${html(handle)}">
<div class="box"><p>${name} will be able to:</p><ul>${scopes}</ul>
<p>Everything it changes appears in your activity log, where you can undo it.</p></div>
<p><button name="decision" value="approve">Allow</button><button name="decision" value="deny">Deny</button></p>
</form>`;
}

/** The authorisation endpoint: sign-in check, consent, and completing the grant. */
async function authorize(request: Request, env: Env): Promise<Response> {
  const oauth = oauthServers(env).authorization.getOAuthApi(env);
  try {
    const cookies = parseCookies(request.headers.get("Cookie") ?? "", SESSION_COOKIE);
    const user = await sessionUser(env.DB, cookies[SESSION_COOKIE]);
    if (request.method === "GET") {
      const authRequest = await oauth.parseAuthRequest(request);
      if (!user) {
        // Sign in on the web app, which brings the owner back here (decision 171).
        const signIn = new URL("/", env.WEB_ORIGIN);
        signIn.searchParams.set("continue", request.url);
        return Response.redirect(signIn.href, 302);
      }
      const details = await oauth.describeConsent(authRequest);
      const consent = await oauth.beginConsent(authRequest);
      return page(
        `Connect ${details.clientName}`,
        consentPage(details, consent.handle, user.name),
        200,
        consent.headers,
      );
    }
    if (request.method !== "POST") return new Response(null, { status: 405 });
    const form = await request.formData();
    const handle = String(form.get("handle") ?? "");
    if (form.get("decision") !== "approve" || !user) {
      const denied = await oauth.denyConsent(request, handle);
      denied.headers.set("Location", denied.redirectTo);
      return new Response(null, { status: 302, headers: denied.headers });
    }
    const chosen = form.getAll("scope").map(String);
    const scope = SCOPES_SUPPORTED.filter((s) => chosen.includes(s));
    if (!scope.includes(SCOPES.read)) scope.unshift(SCOPES.read);
    const approved = await oauth.approveConsent(request, handle, { scope });
    const client = await oauth.lookupClient(approved.request.clientId);
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: user.id,
      metadata: { clientName: client?.clientName ?? approved.request.clientId },
      scope: approved.request.scope,
      props: {
        userId: user.id,
        clientName: client?.clientName ?? approved.request.clientId,
      } satisfies McpProps,
    });
    approved.headers.set("Location", redirectTo);
    return new Response(null, { status: 302, headers: approved.headers });
  } catch (error) {
    if (error instanceof AuthorizationError && error.redirectTo)
      return Response.redirect(error.redirectTo, 302);
    if (error instanceof AuthorizationError || error instanceof CimdFetchError) {
      const message =
        error instanceof AuthorizationError ? error.description : "This app could not be verified.";
      return page(
        "Could not connect",
        `<h1>Could not connect</h1><p>${html(message)}</p><p>Start connecting again from the app.</p>`,
        400,
      );
    }
    throw error;
  }
}
