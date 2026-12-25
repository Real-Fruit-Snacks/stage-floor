/* Server addresses, pairing codes and token exchange. */

/** Convert ws(s):// or http(s):// host URL into http(s)://host:port for REST auth ticket exchange. */
export function deriveHttpBaseUrl(rawWsUrl: string): string {
  const u = new URL(rawWsUrl);
  u.protocol = u.protocol === "wss:" || u.protocol === "https:" ? "https:" : "http:";
  u.pathname = u.pathname.replace(/\/ws\/?$/, "") || "/";
  u.search = "";
  u.hash = "";
  return u.toString().replace(/\/$/, "");
}

/**
 * Build a T3 Code Orchestration Protocol v2 WebSocket URL.
 * Always appends `orchestrationProtocol=2` (required to avoid HTTP 426) and
 * `clientCapabilities=httpUsageLimitSources`. Only attaches a short-lived opaque
 * `wsTicket` returned by `/api/auth/websocket-ticket/rpc` — never a long-lived bearer token.
 */
export function buildT3WebSocketUrl(rawUrl: string, wsTicket?: string): string {
  const u = new URL(rawUrl);
  if (u.pathname === "" || u.pathname === "/") {
    u.pathname = "/ws";
  }
  u.searchParams.set("orchestrationProtocol", "2");
  u.searchParams.set("clientCapabilities", "httpUsageLimitSources");
  if (wsTicket) {
    u.searchParams.set("wsTicket", wsTicket);
  }
  return u.toString();
}

export const T3_TOKEN_EXCHANGE_GRANT_TYPE = "urn:ietf:params:oauth:grant-type:token-exchange";

export const T3_ACCESS_TOKEN_TYPE = "urn:ietf:params:oauth:token-type:access_token";

export const T3_BOOTSTRAP_TOKEN_TYPE = "urn:t3:params:oauth:token-type:environment-bootstrap";

export interface T3ServerProbeResult {
  reachable: boolean;
  label?: string;
  serverVersion?: string;
  protocolVersion?: number;
  authenticated?: boolean;
  authPolicy?: string;
  requiresAuth?: boolean;
}

/** Probe /.well-known/t3/environment and /api/auth/session before opening /ws. */
export async function probeT3Server(
  rawWsUrl: string,
  fetchFn: typeof fetch = globalThis.fetch
): Promise<T3ServerProbeResult> {
  if (typeof fetchFn !== "function") return { reachable: false };
  try {
    const httpBase = deriveHttpBaseUrl(rawWsUrl);
    const [envRes, sessRes] = await Promise.all([
      fetchFn(`${httpBase}/.well-known/t3/environment`, { headers: { accept: "application/json" } }),
      fetchFn(`${httpBase}/api/auth/session`, { headers: { accept: "application/json" } })
    ]);
    if (!envRes.ok && !sessRes.ok) return { reachable: false };
    const env = envRes.ok ? ((await envRes.json()) as Record<string, unknown>) : {};
    const sess = sessRes.ok ? ((await sessRes.json()) as Record<string, unknown>) : {};
    const auth = (sess.auth && typeof sess.auth === "object" ? sess.auth : {}) as Record<string, unknown>;
    const authenticated = Boolean(sess.authenticated);
    const authPolicy = typeof auth.policy === "string" ? auth.policy : undefined;
    return {
      reachable: true,
      label: typeof env.label === "string" ? env.label : undefined,
      serverVersion: typeof env.serverVersion === "string" ? env.serverVersion : undefined,
      protocolVersion: typeof env.orchestrationProtocolVersion === "number" ? env.orchestrationProtocolVersion : undefined,
      authenticated,
      authPolicy,
      requiresAuth: !authenticated && authPolicy !== "loopback-open"
    };
  } catch {
    return { reachable: false };
  }
}

/**
 * Extract a credential (and optional server WS URL) whether the user pastes a full T3 Code
 * pairing link (http(s)://host:port/pair?token=...) or a bare pairing code / bearer token.
 */
export function extractPairingInput(rawInput: string): { token: string; derivedWsUrl?: string; isPairingCode: boolean } {
  const trimmed = rawInput.trim();
  if (!trimmed) return { token: "", isPairingCode: false };
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const u = new URL(trimmed);
      const hashParams = new URLSearchParams(u.hash.replace(/^#/, ""));
      const tok =
        u.searchParams.get("token") ||
        u.searchParams.get("code") ||
        u.searchParams.get("credential") ||
        hashParams.get("token") ||
        hashParams.get("code") ||
        "";
      const wsProto = u.protocol === "https:" ? "wss:" : "ws:";
      // Preserve reverse-proxy base subpaths (e.g. /t3/pair -> /t3/ws)
      const basePath = u.pathname.replace(/\/pair\/?$/i, "").replace(/\/+$/, "");
      const derivedWsUrl = `${wsProto}//${u.host}${basePath}/ws`;
      if (tok.trim()) {
        return { token: tok.trim(), derivedWsUrl, isPairingCode: true };
      }
      // Valid HTTP(S) URL without any pairing token/code: never treat the URL itself as a bearer token
      return { token: "", derivedWsUrl, isPairingCode: false };
    }
  } catch {
    /* not a URL; treat as raw credential */
  }
  const isShortCode = /^[A-Z0-9-]{6,20}$/.test(trimmed);
  return { token: trimmed, isPairingCode: isShortCode };
}

/**
 * Validate a pasted or QR-scanned pairing payload before applying it in ConnectModal.
 * Rejects bare URLs without tokens and arbitrary non-pairing QR strings.
 */
export function validatePairingCapture(
  rawInput: string,
  source: "paste" | "qr"
): { ok: boolean; token?: string; derivedWsUrl?: string; error?: string } {
  const clean = rawInput.trim();
  if (!clean) return { ok: false, error: "Empty pairing input." };
  const parsed = extractPairingInput(clean);
  if (!parsed.token) {
    return {
      ok: false,
      derivedWsUrl: parsed.derivedWsUrl,
      error:
        source === "qr"
          ? "[!] Scanned QR does not contain a T3 Code pairing token."
          : "[!] This link has no pairing token. Paste the full pairing link or code."
    };
  }
  if (source === "qr" && !parsed.derivedWsUrl && !parsed.isPairingCode) {
    return {
      ok: false,
      error: "[!] Scanned QR is not a T3 Code pairing link or code."
    };
  }
  return { ok: true, token: clean, derivedWsUrl: parsed.derivedWsUrl };
}

/**
 * Exchange a T3 Code one-time pairing code / link token via RFC 8693 POST /oauth/token
 * for a reusable Bearer access token.
 */
export async function exchangePairingCredentialForBearer(
  rawWsUrl: string,
  credential: string,
  fetchFn: typeof fetch = globalThis.fetch
): Promise<{ accessToken: string; expiresIn?: number; scope?: string } | null> {
  if (typeof fetchFn !== "function") return null;
  try {
    const httpBase = deriveHttpBaseUrl(rawWsUrl);
    const form = new URLSearchParams({
      grant_type: T3_TOKEN_EXCHANGE_GRANT_TYPE,
      subject_token: credential.trim(),
      subject_token_type: T3_BOOTSTRAP_TOKEN_TYPE,
      requested_token_type: T3_ACCESS_TOKEN_TYPE,
      client_label: "Stage Floor",
      client_device_type: "desktop"
    });
    const res = await fetchFn(`${httpBase}/oauth/token`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json"
      },
      body: form.toString()
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { access_token?: unknown; expires_in?: unknown; scope?: unknown };
    if (typeof data?.access_token === "string" && data.access_token.trim()) {
      return {
        accessToken: data.access_token.trim(),
        expiresIn: typeof data.expires_in === "number" ? data.expires_in : undefined,
        scope: typeof data.scope === "string" ? data.scope : undefined
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Exchange a bearer token for a short-lived T3 Code WebSocket ticket via
 * POST /api/auth/websocket-ticket/rpc (falling back to /api/auth/websocket-ticket on 404).
 */
export async function exchangeBearerForWsTicket(
  rawWsUrl: string,
  bearerToken: string,
  fetchFn: typeof fetch = globalThis.fetch
): Promise<string | undefined> {
  if (typeof fetchFn !== "function") return undefined;
  const httpBase = deriveHttpBaseUrl(rawWsUrl);
  const endpoints = [`${httpBase}/api/auth/websocket-ticket/rpc`, `${httpBase}/api/auth/websocket-ticket`];
  for (const endpoint of endpoints) {
    try {
      const res = await fetchFn(endpoint, {
        method: "POST",
        headers: {
          authorization: `Bearer ${bearerToken}`,
          accept: "application/json"
        }
      });
      if (res.status === 404) continue;
      if (!res.ok) return undefined;
      const body = (await res.json()) as { ticket?: unknown };
      if (typeof body?.ticket === "string" && body.ticket.trim()) {
        return body.ticket.trim();
      }
      return undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/* --------------------------------------------------------------------------
   DETERMINISTIC T3 THREAD -> 2D FLOOR AGENT & USAGE MAPPERS
   -------------------------------------------------------------------------- */
