import { env } from "cloudflare:test";
import { CreatedInvite, Invite, InviteList, Me } from "@library/schema";
import { describe, expect, it } from "vitest";
import { SoftwareAuthenticator } from "./authenticator";
import { call, cookieFrom, createUser, WEB_ORIGIN } from "./helpers";

/** Invites made on the admin page (decision 239). */

const post = (path: string, body: unknown, cookie?: string) =>
  call(path, { method: "POST", body: JSON.stringify(body), ...(cookie ? { cookie } : {}) });

async function createAdmin() {
  const user = await createUser("Owner");
  await env.DB.prepare("UPDATE users SET admin = 1 WHERE id = ?").bind(user.id).run();
  return user;
}

async function register(token: string, name: string) {
  const authenticator = new SoftwareAuthenticator(WEB_ORIGIN);
  const start = await post("/auth/register/options", { token, name });
  if (start.status !== 200) return start;
  const { challengeId, options } = (await start.json()) as {
    challengeId: string;
    options: { challenge: string; user: { id: string }; rp: { id: string } };
  };
  return post("/auth/register/verify", {
    challengeId,
    response: await authenticator.register(options),
    name,
  });
}

const tokenOf = (link: string) => new URL(link).hash.replace("#invite=", "");

describe("invites on the admin page", () => {
  it("are for admins only", async () => {
    const member = await createUser();
    expect((await call("/admin/invites", { cookie: member.cookie })).status).toBe(403);
    expect((await post("/admin/invites", {}, member.cookie)).status).toBe(403);
  });

  it("makes a one-time link that registers a new account, and lists who used it", async () => {
    const owner = await createAdmin();
    const response = await post("/admin/invites", { note: "for Ada", days: 3 }, owner.cookie);
    expect(response.status).toBe(201);
    const { invite, link } = CreatedInvite.parse(await response.json());
    expect(link.startsWith(`${WEB_ORIGIN}/register#invite=`)).toBe(true);
    expect(invite).toMatchObject({ note: "for Ada", usedAt: null, revoked: false });
    expect(invite.expiresAt - invite.createdAt).toBe(3 * 86_400_000);

    // Only the token's hash is stored.
    const stored = await env.DB.prepare("SELECT token_hash, created_by FROM invites WHERE id = ?")
      .bind(invite.id)
      .first<{ token_hash: string; created_by: string }>();
    expect(stored?.token_hash).not.toContain(tokenOf(link));
    expect(stored?.created_by).toBe(owner.id);

    const registered = await register(tokenOf(link), "Ada");
    expect(registered.status).toBe(200);
    // An admin already exists, so the new account is not one.
    const me = Me.parse(await (await call("/me", { cookie: cookieFrom(registered) })).json());
    expect(me?.admin).toBe(false);
    expect((await register(tokenOf(link), "Ada again")).status).toBe(403);

    const list = InviteList.parse(
      await (await call("/admin/invites", { cookie: owner.cookie })).json(),
    );
    const listed = list.invites.find((i) => i.id === invite.id);
    expect(listed).toMatchObject({ usedBy: "Ada", revoked: false });
    expect(listed?.usedAt).not.toBeNull();
    // A used invite cannot be withdrawn.
    expect(
      (await call(`/admin/invites/${invite.id}`, { method: "DELETE", cookie: owner.cookie }))
        .status,
    ).toBe(409);
  });

  it("withdraws an unused invite, after which its link no longer works", async () => {
    const owner = await createAdmin();
    const { invite, link } = CreatedInvite.parse(
      await (await post("/admin/invites", {}, owner.cookie)).json(),
    );
    expect(invite.expiresAt - invite.createdAt).toBe(7 * 86_400_000);
    const withdrawn = await call(`/admin/invites/${invite.id}`, {
      method: "DELETE",
      cookie: owner.cookie,
    });
    expect(Invite.parse(await withdrawn.json()).revoked).toBe(true);
    expect((await register(tokenOf(link), "Too late")).status).toBe(403);
    expect(
      (await call("/admin/invites/nope", { method: "DELETE", cookie: owner.cookie })).status,
    ).toBe(404);
  });

  it("refuses an invite that lasts too long", async () => {
    const owner = await createAdmin();
    expect((await post("/admin/invites", { days: 90 }, owner.cookie)).status).toBe(400);
  });
});
