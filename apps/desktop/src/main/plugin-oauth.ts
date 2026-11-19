import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { shell } from "electron";
import type { PluginAuthSession, PluginOAuthOptions } from "@pi-workbench/plugin-api";

/** Users get five minutes to finish the consent screen before we give up. */
const CALLBACK_TIMEOUT = 5 * 60_000;

const randomToken = (): string => randomBytes(32).toString("base64url");
const challengeFor = (verifier: string): string =>
  createHash("sha256").update(verifier).digest("base64url");

interface CallbackResult {
  code: string;
}

interface TokenPayload {
  access_token?: string;
  token_type?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

const html = (message: string): string =>
  `<!doctype html><meta charset="utf-8"><title>Pi Workbench</title>` +
  `<style>body{font:14px/1.6 system-ui;margin:0;display:grid;place-items:center;height:100vh;background:#0d1117;color:#e6edf3}` +
  `main{text-align:center;max-width:32rem;padding:2rem}</style>` +
  `<main><h1 style="font-size:1.1rem">${message}</h1>` +
  `<p style="color:#8b949e">You can close this tab and return to Pi Workbench.</p></main>`;

async function listen(server: Server, ports: number[] | undefined): Promise<number> {
  const candidates = ports?.length ? ports : [0];
  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      return await new Promise<number>((resolvePort, rejectPort) => {
        const onError = (error: Error) => {
          server.off("listening", onListening);
          rejectPort(error);
        };
        const onListening = () => {
          server.off("error", onError);
          const address = server.address();
          resolvePort(typeof address === "object" && address ? address.port : candidate);
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(candidate, "127.0.0.1");
      });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("OAuth loopback port unavailable");
}

function waitForCallback(server: Server, state: string): Promise<CallbackResult> {
  return new Promise<CallbackResult>((resolveCode, rejectCode) => {
    const finish = (error?: Error, code?: string) => {
      clearTimeout(timer);
      server.off("request", onRequest);
      if (error) rejectCode(error);
      else resolveCode({ code: code! });
    };
    const timer = setTimeout(() => {
      finish(new Error("OAuth authorization timed out"));
    }, CALLBACK_TIMEOUT);

    const onRequest = (request: IncomingMessage, response: ServerResponse) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (url.pathname !== "/oauth/callback") {
        response.writeHead(404).end();
        return;
      }
      if (url.searchParams.get("state") !== state) {
        response.writeHead(400, { "content-type": "text/html; charset=utf-8" }).end(
          html("Authorization state mismatch — please retry from the app."),
        );
        finish(new Error("OAuth state mismatch"));
        return;
      }
      const error = url.searchParams.get("error");
      if (error) {
        const description = url.searchParams.get("error_description") ?? error;
        response.writeHead(400, { "content-type": "text/html; charset=utf-8" }).end(
          html(`Authorization failed: ${description}`),
        );
        finish(new Error(`OAuth authorization failed: ${description}`));
        return;
      }
      const code = url.searchParams.get("code");
      if (!code) {
        response.writeHead(400, { "content-type": "text/html; charset=utf-8" }).end(
          html("Authorization code missing — please retry from the app."),
        );
        finish(new Error("OAuth authorization code missing"));
        return;
      }
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(
        html("Authorization complete."),
      );
      finish(undefined, code);
    };

    server.on("request", onRequest);
  });
}

async function exchangeToken(
  options: PluginOAuthOptions,
  code: string,
  redirectUri: string,
  verifier: string,
): Promise<PluginAuthSession> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: options.clientId,
    code_verifier: verifier,
  });
  if (options.clientSecret) body.set("client_secret", options.clientSecret);

  const response = await fetch(options.tokenUrl, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    },
    body,
  });
  const payload = (await response.json().catch(() => ({}))) as TokenPayload;
  if (!response.ok || !payload.access_token) {
    throw new Error(
      payload.error_description ?? payload.error ?? `OAuth token exchange failed (${response.status})`,
    );
  }
  return {
    accessToken: payload.access_token,
    tokenType: payload.token_type,
    refreshToken: payload.refresh_token,
    expiresAt: payload.expires_in ? Date.now() + payload.expires_in * 1000 : undefined,
    scopes: payload.scope ? payload.scope.split(/\s+/).filter(Boolean) : options.scopes,
  };
}

/**
 * Runs an authorization-code + PKCE flow against a loopback redirect. Tokens
 * stay in the plugin process; only the resulting session is handed back.
 */
export async function authorizeOAuth(options: PluginOAuthOptions): Promise<PluginAuthSession> {
  const state = randomToken();
  const verifier = randomToken();
  const server = createServer();
  try {
    const port = await listen(server, options.ports);
    const redirectUri = `http://127.0.0.1:${port}/oauth/callback`;
    const authorize = new URL(options.authorizeUrl);
    authorize.searchParams.set("response_type", "code");
    authorize.searchParams.set("client_id", options.clientId);
    authorize.searchParams.set("redirect_uri", redirectUri);
    authorize.searchParams.set("state", state);
    authorize.searchParams.set("code_challenge", challengeFor(verifier));
    authorize.searchParams.set("code_challenge_method", "S256");
    if (options.scopes?.length) authorize.searchParams.set("scope", options.scopes.join(" "));
    for (const [key, value] of Object.entries(options.authorizeParams ?? {})) {
      authorize.searchParams.set(key, value);
    }

    const waiting = waitForCallback(server, state);
    await shell.openExternal(authorize.toString());
    const { code } = await waiting;
    return await exchangeToken(options, code, redirectUri, verifier);
  } finally {
    server.close();
  }
}
