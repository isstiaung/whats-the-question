// Google sign-in for hosts: OpenID Connect authorization-code flow with PKCE.
// No library — two redirects and one token exchange. The ID token comes straight
// from Google's token endpoint over TLS in exchange for our client secret, so
// (per Google's OIDC docs) its signature needn't be re-verified; we still check
// issuer, audience, expiry, nonce and that the email is verified.
import { base64url, base64urlDecodeText, base64urlEncodeText, hmac, safeEqual } from "./auth";

export const OAUTH_COOKIE = "wtq_oauth";
export const OAUTH_COOKIE_PATH = "/auth/google";
export const OAUTH_MAX_AGE = 10 * 60; // seconds to finish signing in

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

export function callbackUrl(origin: string): string {
  return `${origin}/auth/google/callback`;
}

function randomToken(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function sha256(text: string): Promise<string> {
  return base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

export type OAuthState = { state: string; nonce: string; verifier: string; from: string };

/** Starts a sign-in: the Google URL to redirect to, plus the signed cookie holding the secrets. */
export async function beginSignIn(
  signingKey: string,
  clientId: string,
  origin: string,
  from: string
): Promise<{ url: string; cookie: string }> {
  const flow: OAuthState = { state: randomToken(), nonce: randomToken(), verifier: randomToken(48), from };
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callbackUrl(origin),
    response_type: "code",
    scope: "openid email",
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: await sha256(flow.verifier),
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return { url: `${AUTH_ENDPOINT}?${params}`, cookie: await sealState(signingKey, flow) };
}

async function sealState(signingKey: string, flow: OAuthState): Promise<string> {
  const body = base64urlEncodeText(JSON.stringify(flow));
  return `${body}.${await hmac(signingKey, `oauth.${body}`)}`;
}

/** Reads the sign-in cookie back; null if missing or tampered with. */
export async function openState(signingKey: string, cookie: string | undefined): Promise<OAuthState | null> {
  if (!cookie) return null;
  const [body, sig, extra] = cookie.split(".");
  if (!body || !sig || extra !== undefined) return null;
  if (!safeEqual(sig, await hmac(signingKey, `oauth.${body}`))) return null;
  try {
    const flow = JSON.parse(base64urlDecodeText(body) ?? "") as Partial<OAuthState>;
    if (typeof flow.state !== "string" || typeof flow.nonce !== "string" || typeof flow.verifier !== "string" || typeof flow.from !== "string") {
      return null;
    }
    return flow as OAuthState;
  } catch {
    return null;
  }
}

/** Checks a decoded ID token's claims; returns the verified email (lowercase) or an error. */
export function checkIdTokenClaims(
  claims: Record<string, unknown>,
  clientId: string,
  nonce: string,
  nowMs = Date.now()
): { email: string } | { error: string } {
  if (typeof claims.iss !== "string" || !ISSUERS.has(claims.iss)) return { error: "wrong issuer" };
  const audOk = claims.aud === clientId || (Array.isArray(claims.aud) && claims.aud.includes(clientId));
  if (!audOk) return { error: "wrong audience" };
  if (typeof claims.exp !== "number" || claims.exp * 1000 < nowMs) return { error: "expired" };
  if (claims.nonce !== nonce) return { error: "nonce mismatch" };
  if (typeof claims.email !== "string" || !claims.email) return { error: "no email" };
  if (claims.email_verified !== true && claims.email_verified !== "true") return { error: "email not verified" };
  return { email: claims.email.trim().toLowerCase() };
}

/** Swaps the authorization code for an ID token and returns the verified email. */
export async function finishSignIn(
  config: { clientId: string; clientSecret: string },
  origin: string,
  code: string,
  flow: OAuthState,
  fetchImpl: typeof fetch = fetch
): Promise<{ email: string } | { error: string }> {
  const res = await fetchImpl(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: callbackUrl(origin),
      grant_type: "authorization_code",
      code_verifier: flow.verifier,
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    return { error: `token exchange failed (${res.status}) ${detail.slice(0, 200)}` };
  }
  const json = (await res.json()) as { id_token?: unknown };
  if (typeof json.id_token !== "string") return { error: "no id_token in response" };
  const payload = json.id_token.split(".")[1];
  const decoded = payload ? base64urlDecodeText(payload) : null;
  if (!decoded) return { error: "malformed id_token" };
  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(decoded) as Record<string, unknown>;
  } catch {
    return { error: "malformed id_token" };
  }
  return checkIdTokenClaims(claims, config.clientId, flow.nonce);
}
