/** Calls to the Library API. The session is an HttpOnly cookie, so every request includes credentials. */
import { type Item, ItemList, Me, SaveResponse } from "@library/schema";
import {
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface Api {
  me(): Promise<Me | null>;
  listItems(page?: {
    limit?: number;
    before?: string;
  }): Promise<{ items: Item[]; next: string | null }>;
  save(url: string): Promise<SaveResponse>;
  register(inviteToken: string, name: string): Promise<Me>;
  signIn(): Promise<Me>;
  signOut(): Promise<void>;
}

export function createApi(
  baseUrl: string,
  webauthn = { startRegistration, startAuthentication },
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Api {
  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetchImpl(new URL(path, baseUrl), {
      ...init,
      credentials: "include",
      headers: init.body ? { "Content-Type": "application/json" } : {},
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      throw new ApiError(response.status, body.error ?? `Request failed (${response.status})`);
    }
    return (response.status === 204 ? undefined : await response.json()) as T;
  }
  const post = <T>(path: string, body: unknown = {}) =>
    request<T>(path, { method: "POST", body: JSON.stringify(body) });

  return {
    async me() {
      try {
        return Me.parse(await request("/me"));
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    async listItems(page = {}) {
      const query = new URLSearchParams();
      if (page.limit) query.set("limit", String(page.limit));
      if (page.before) query.set("before", page.before);
      return ItemList.parse(await request(`/items${query.size ? `?${query}` : ""}`));
    },
    async save(url) {
      return SaveResponse.parse(await post("/items", { url }));
    },
    async register(token, name) {
      const { challengeId, options } = await post<{
        challengeId: string;
        options: PublicKeyCredentialCreationOptionsJSON;
      }>("/auth/register/options", { token, name });
      const response: RegistrationResponseJSON = await webauthn.startRegistration({
        optionsJSON: options,
      });
      return Me.parse(await post("/auth/register/verify", { challengeId, response, name }));
    },
    async signIn() {
      const { challengeId, options } = await post<{
        challengeId: string;
        options: PublicKeyCredentialRequestOptionsJSON;
      }>("/auth/sign-in/options");
      const response: AuthenticationResponseJSON = await webauthn.startAuthentication({
        optionsJSON: options,
      });
      return Me.parse(await post("/auth/sign-in/verify", { challengeId, response }));
    },
    async signOut() {
      await post("/auth/sign-out");
    },
  };
}
