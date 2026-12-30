// Hot Aisle Console: static assets, email authentication, and a stateless API proxy.
//
// Routes:
//   /auth/*       email sign-in, API-key verification, session status, refresh,
//                 sign-out, and authenticated derivation of the browser-history encryption key
//   /api/*        forward requests to the configured Hot Aisle API without following redirects
//   /records/*    retired; returns 410, as does /live/*
//   other paths   serve the app; /__preview is restricted to preview.localhost
//
// Credentials:
//   API keys arrive in Authorization headers for each request and are never persisted here.
//   Email-session tokens and pending login claims stay in encrypted HttpOnly, Secure,
//   SameSite=Strict cookies; their secrets are not returned in frontend response bodies.
//   History is encrypted in browser storage. This Worker verifies the account before
//   deriving its key with HISTORY_SECRET and stores neither history nor per-account keys.
//
// Request protections:
//   /auth and /api require X-Requested-With: hotaisle-console and reject a mismatched
//   Origin when supplied. These are browser CSRF protections, not authentication.
//   Auth and API calls have rate limits; request bodies are bounded where consumed.
//   Auth/API responses use no-store, and security headers also cover static assets.
//   Cloudflare diagnostics are configured separately; never log credentials or request bodies.

import { EVENT_PATH } from "../../shared/attribution";
import { recordApproval, verifiedEvent, visitFrom } from "./attribution";
import type { PeerAttribution } from "./client-peer";
import { CLIENT_PEER_HEADER, clientPeerHeader } from "./client-peer";
import { bootSelection, recordBoot } from "./cloud-init-counts";
import { emailLoginFingerprint } from "./email-login-fingerprint";
import { historyKey } from "./history-key";
import type { Credential, Env, TokenPair } from "./hotaisle";
import {
	apiBase,
	authHeaders,
	completeEmailLogin,
	logoutEmailSession,
	refreshEmailSession,
	send,
	startEmailLogin,
	waitEmailLogin,
	whoIs,
} from "./hotaisle";
import { allowRate, requestIp } from "./rate-limit";
import type { Session } from "./session";
import { newSessionId, readSession, sessionCookie } from "./session";

const TOKEN_SCHEME_PATTERN = /^(?:Bearer|Token)\s+/iu;
const WHITESPACE_PATTERN = /\s/u;
const MAX_EMAIL_START_BYTES = 1024;
const MAX_API_BODY_BYTES = 1024 * 1024;

const SECURITY_HEADERS: Record<string, string> = {
	"Content-Security-Policy":
		"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
	"Referrer-Policy": "no-referrer",
	"Strict-Transport-Security": "max-age=31536000",
	"X-Content-Type-Options": "nosniff",
	"X-Frame-Options": "DENY",
};

function withHeaders(
	r: Response,
	extra: Record<string, string> = {}
): Response {
	const out = new Response(r.body, r);
	for (const [k, v] of Object.entries({ ...SECURITY_HEADERS, ...extra })) {
		out.headers.set(k, v);
	}
	return out;
}

const json = (v: unknown, status = 200, headers: Record<string, string> = {}) =>
	withHeaders(
		new Response(JSON.stringify(v), {
			headers: {
				"Cache-Control": "no-store",
				"Content-Type": "application/json",
				...headers,
			},
			status,
		})
	);
const fail = (
	status: number,
	message: string,
	headers: Record<string, string> = {}
) =>
	withHeaders(
		new Response(message, {
			headers: {
				"Cache-Control": "no-store",
				"Content-Type": "text/plain; charset=utf-8",
				...headers,
			},
			status,
		})
	);

async function rateLimitResponse(
	limiter: RateLimit,
	secret: string,
	scope: string,
	actor: string
): Promise<Response | undefined> {
	try {
		if (await allowRate(limiter, secret, scope, actor)) {
			return undefined;
		}
		return fail(429, "Too many requests. Try again shortly.", {
			"Retry-After": "60",
		});
	} catch {
		return fail(503, "Request limiting is temporarily unavailable.");
	}
}

async function readBody(
	req: Request,
	limit: number
): Promise<Uint8Array | null> {
	const declaredLength = Number(req.headers.get("Content-Length"));
	if (Number.isFinite(declaredLength) && declaredLength > limit) {
		return null;
	}
	if (!req.body) {
		return new Uint8Array();
	}
	const chunks: Uint8Array[] = [];
	let length = 0;
	for await (const chunk of req.body) {
		length += chunk.byteLength;
		if (length > limit) {
			return null;
		}
		chunks.push(chunk);
	}
	const body = new Uint8Array(length);
	let offset = 0;
	for (const chunk of chunks) {
		body.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return body;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

const ACCESS_RENEWAL_WINDOW_MS = 60_000;

const SESSION_RESPONSE_HEADERS = {
	"Cross-Origin-Resource-Policy": "same-origin",
};

function nextSessionCheckIn(pair: TokenPair, now: number) {
	// If access already lasts until the absolute deadline, renewal cannot help.
	const lead =
		pair.accessExpiresAt < pair.sessionExpiresAt ? ACCESS_RENEWAL_WINDOW_MS : 0;
	return Math.max(0, pair.accessExpiresAt - now - lead);
}

function isAuthenticatedSession(
	session: Session | undefined,
	now: number
): session is Session & { pair: TokenPair } {
	if (!session?.pair || session.ended) {
		return false;
	}
	return (
		session.exp > now &&
		session.pair.refreshExpiresAt > now &&
		session.pair.sessionExpiresAt > now
	);
}

function peerFor(req: Request, sessionId?: string): PeerAttribution {
	return { clientIp: req.headers.get("CF-Connecting-IP"), sessionId };
}

/** Browser Web Locks serialize cookie exchanges; no per-isolate mutex can do so. */
async function withEmailSession(
	req: Request,
	env: Env,
	session: Session | undefined,
	request: (
		credential: Credential,
		pair: TokenPair
	) => Response | Promise<Response>
): Promise<Response> {
	const now = Date.now();
	if (!isAuthenticatedSession(session, now)) {
		return fail(401, "Sign in again.", { "X-Session-Ended": "true" });
	}
	const sessionIdField = session.id ? { id: session.id } : {};
	let { pair } = session;
	let cookie: string | undefined;
	if (nextSessionCheckIn(pair, now) === 0) {
		const refreshed = await refreshEmailSession(
			env,
			pair,
			peerFor(req, session.id)
		);
		if (!refreshed) {
			return fail(401, "This sign-in ended. Sign in again.", {
				"Set-Cookie": await sessionCookie(env.SESSION_SECRET, {
					ended: true,
					...sessionIdField,
					kind: "email",
					pair,
				}),
				"X-Session-Ended": "true",
			});
		}
		pair = refreshed;
		cookie = await sessionCookie(env.SESSION_SECRET, {
			...sessionIdField,
			kind: "email",
			pair,
		});
	}
	let response: Response;
	try {
		response = await request({ kind: "email", token: pair.accessToken }, pair);
	} catch {
		response = fail(502, "Could not complete the authenticated request.");
	}
	return cookie ? withHeaders(response, { "Set-Cookie": cookie }) : response;
}

async function measureConsole(
	req: Request,
	env: Env,
	url: URL,
	origin: string | null
) {
	const visit = visitFrom(req);
	if (req.method !== "POST" || origin !== url.origin || !visit) {
		return fail(400, "Invalid attribution event.");
	}
	const kind = req.headers.get("X-Hot-Aisle-Event");
	if (kind !== "console_loaded" && kind !== "launch_started") {
		return fail(400, "Invalid attribution event.");
	}
	// Workers can expose a stream for Content-Length: 0. Reject actual payload bytes.
	if (req.body && (await readBody(req, 0).catch(() => null)) === null) {
		return fail(400, "Invalid attribution event.");
	}
	if (!(env.ATTRIBUTION_LIMIT && env.ATTRIBUTION_QUEUE)) {
		return fail(503, "Attribution unavailable.");
	}
	const limited = await rateLimitResponse(
		env.ATTRIBUTION_LIMIT,
		env.SESSION_SECRET,
		"attribution",
		requestIp(req)
	);
	if (limited) {
		return limited;
	}
	try {
		await env.ATTRIBUTION_QUEUE.send({ v: 1, kind, visit, at: Date.now() });
		return withHeaders(
			new Response(null, {
				status: 204,
				headers: { "Cache-Control": "no-store" },
			})
		);
	} catch {
		return fail(503, "Attribution unavailable.");
	}
}

async function sendVerifiedEvent(
	env: Env,
	req: Request,
	path: string,
	response: Response,
	cred: Credential,
	sessionId?: string
) {
	if (!env.ATTRIBUTION_QUEUE) {
		return;
	}
	try {
		const event = await verifiedEvent(env, req, path, response, async () => {
			// Only for a successful Team or reservation creation. Use the exact
			// credential that committed the operation, never a browser identity.
			const identity = await whoIs(env, cred, peerFor(req, sessionId));
			return identity.ok ? identity.who.user : undefined;
		});
		if (event) {
			await env.ATTRIBUTION_QUEUE.send(event);
		}
	} catch {
		// Measurement must not interrupt authenticated API requests.
	}
}

export default {
	async fetch(
		req: Request,
		env: Env,
		ctx?: ExecutionContext
	): Promise<Response> {
		const url = new URL(req.url);
		if (
			url.pathname.startsWith("/__preview") &&
			url.hostname !== "preview.localhost"
		) {
			return fail(404, "not found");
		}
		const [, area] = url.pathname.split("/");
		if (
			url.hostname === "preview.localhost" &&
			(area === "api" || area === "auth")
		) {
			return fail(
				403,
				"The preview origin cannot call the real API. Open /__preview/ for simulated machines."
			);
		}
		if (area === "records" || area === "live") {
			return fail(
				410,
				"Server-side console records and live channels have been removed. Reload the console to use browser-session data and automatic availability checks."
			);
		}
		if (
			area !== "auth" &&
			area !== "api" &&
			area !== "records" &&
			area !== "live"
		) {
			return withHeaders(await env.ASSETS.fetch(req));
		}

		// only this site's own pages can call these
		if (req.headers.get("X-Requested-With") !== "hotaisle-console") {
			return fail(403, "missing X-Requested-With header");
		}
		const origin = req.headers.get("Origin");
		if (origin && origin !== url.origin) {
			return fail(403, "cross-origin request refused");
		}

		if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
			return fail(
				500,
				"This Worker has no SESSION_SECRET. Set a secret of 32+ random characters in Cloudflare (locally, in .dev.vars)."
			);
		}
		if (url.pathname === EVENT_PATH) {
			return measureConsole(req, env, url, origin);
		}
		const authorization = req.headers.get("Authorization");
		if (authorization !== null && area !== "auth") {
			return stateless(req, env, url, authorization, ctx);
		}
		const session = await readSession(req, env.SESSION_SECRET);
		if (area === "auth") {
			return auth(req, env, url, session, ctx);
		}
		if (area === "api") {
			return withEmailSession(req, env, session, (credential) =>
				proxy(req, env, url, credential, ctx, session?.id)
			);
		}
		return fail(404, "not found");
	},
} satisfies ExportedHandler<Env>;

// ---------------------------------------------------------------- sign-in

async function auth(
	req: Request,
	env: Env,
	url: URL,
	session: Session | undefined,
	ctx?: ExecutionContext
): Promise<Response> {
	switch (`${req.method} ${url.pathname}`) {
		case "GET /auth/status":
			return await authGetAuthStatus(env, session);
		case "GET /auth/key":
			return await authGetAuthKey(req, env, ctx);
		case "POST /auth/history-key":
			return await authPostHistoryKey(req, env, url, session);
		case "POST /auth/refresh": {
			const limited = await rateLimitResponse(
				env.AUTH_RATE_LIMITER,
				env.SESSION_SECRET,
				"auth-refresh",
				requestIp(req)
			);
			if (limited) {
				return limited;
			}
			return await withEmailSession(req, env, session, (_, pair) =>
				json(
					{ check_session_in_ms: nextSessionCheckIn(pair, Date.now()) },
					200,
					SESSION_RESPONSE_HEADERS
				)
			);
		}
		case "POST /auth/email/start":
			return await authPostAuthEmailStart(req, env, session);
		case "POST /auth/email/wait":
			return await authPostAuthEmailWait(req, env, session, ctx);
		case "POST /auth/signout":
			return await authPostAuthSignout(req, env, session);
		default:
			return fail(404, "not found");
	}
}

async function authPostHistoryKey(
	req: Request,
	env: Env,
	url: URL,
	session: Session | undefined
) {
	const header = req.headers.get("Authorization");
	if (header === null) {
		return await withEmailSession(req, env, session, (sessionCredential) =>
			historyKeyResponse(req, env, url, sessionCredential, session?.id)
		);
	}
	const credential = keyFromHeader(header);
	if (!credential) {
		return fail(401, "Sign in to unlock browser history.");
	}
	return await historyKeyResponse(req, env, url, credential);
}

async function historyKeyResponse(
	req: Request,
	env: Env,
	url: URL,
	credential: Credential,
	sessionId?: string
) {
	const limited = await rateLimitResponse(
		env.AUTH_RATE_LIMITER,
		env.SESSION_SECRET,
		"auth-verify",
		requestIp(req)
	);
	if (limited) {
		return limited;
	}
	const who = await whoIs(env, credential, peerFor(req, sessionId));
	if (!who.ok) {
		return fail(who.status, "Sign in again to unlock browser history.");
	}
	if (!env.HISTORY_SECRET || env.HISTORY_SECRET.length < 32) {
		return fail(
			503,
			"Encrypted browser history is unavailable until HISTORY_SECRET is configured. Existing saved history has not been changed."
		);
	}
	try {
		return json(
			await historyKey(env.HISTORY_SECRET, url.origin, who.who),
			200,
			{ "Cross-Origin-Resource-Policy": "same-origin" }
		);
	} catch {
		return fail(
			502,
			"Could not establish the account identity for browser history. Existing saved history has not been changed."
		);
	}
}
async function authGetAuthStatus(env: Env, session: Session | undefined) {
	const now = Date.now();
	const signedIn = isAuthenticatedSession(session, now);
	const checkIn = signedIn ? nextSessionCheckIn(session.pair, now) : undefined;
	return json(
		{
			can_resume: checkIn !== undefined && checkIn > 0,
			check_session_in_ms: checkIn,
			email_login: true,
			kind: signedIn ? session.kind : undefined,
			passkeys: false,
			signed_in: signedIn,
			version: env.VERSION ?? "dev",
			waiting_for_email: session?.pending
				? {
						email: session.pending.email,
						expires_at: session.pending.expires_at,
						request_code: await emailLoginFingerprint(session.pending.ticket),
					}
				: undefined,
		},
		200,
		SESSION_RESPONSE_HEADERS
	);
}

// Background accounting must never delay returning an approved session.
function deliverMeasurement(
	ctx: ExecutionContext | undefined,
	work: Promise<void>
) {
	if (ctx) {
		ctx.waitUntil(work);
		return;
	}
	return work;
}

async function authGetAuthKey(req: Request, env: Env, ctx?: ExecutionContext) {
	const credential = keyFromHeader(req.headers.get("Authorization"));
	if (!credential) {
		return fail(401, "An API key is required for this request.");
	}
	const limited = await rateLimitResponse(
		env.AUTH_RATE_LIMITER,
		env.SESSION_SECRET,
		"auth-verify",
		requestIp(req)
	);
	if (limited) {
		return limited;
	}
	const who = await whoIs(env, credential, peerFor(req));
	if (!who.ok) {
		return fail(who.status, "Hot Aisle did not accept this API key.");
	}
	await deliverMeasurement(ctx, recordApproval(env, req, who.who.user));
	return json(JSON.parse(who.body));
}

async function authPostAuthEmailStart(
	req: Request,
	env: Env,
	session: Session | undefined
) {
	const ipLimit = await rateLimitResponse(
		env.EMAIL_LOGIN_IP_RATE_LIMITER,
		env.SESSION_SECRET,
		"email-start-ip",
		requestIp(req)
	);
	if (ipLimit) {
		return ipLimit;
	}
	const body = await readBody(req, MAX_EMAIL_START_BYTES);
	if (!body) {
		return fail(413, "Email sign-in request is too large.");
	}
	let email = "";
	try {
		const parsed = JSON.parse(
			new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(body)
		) as {
			email?: string;
		};
		email = (parsed.email ?? "").trim();
	} catch {
		return fail(400, "That doesn't look like an email address.");
	}
	if (!EMAIL.test(email) || email.length > 254) {
		return fail(400, "That doesn't look like an email address.");
	}
	const emailLimit = await rateLimitResponse(
		env.EMAIL_LOGIN_EMAIL_RATE_LIMITER,
		env.SESSION_SECRET,
		"email-start-address",
		email.toLowerCase()
	);
	if (emailLimit) {
		return emailLimit;
	}
	const previousSessionId = session?.id ? { id: session.id } : {};
	if (
		session?.pair &&
		!(await logoutEmailSession(
			env,
			session.pair.refreshToken,
			peerFor(req, session.id)
		))
	) {
		return fail(
			502,
			"Could not revoke the previous sign-in. Sign out and try again.",
			{
				"Set-Cookie": await sessionCookie(env.SESSION_SECRET, {
					ended: true,
					...previousSessionId,
					kind: "email",
					pair: session.pair,
				}),
				"X-Session-Ended": "true",
			}
		);
	}
	const sessionId = newSessionId();
	const r = await startEmailLogin(env, email, peerFor(req, sessionId));
	if (!r.ok) {
		return fail(
			r.status,
			r.message,
			session?.pair
				? {
						"Set-Cookie": await sessionCookie(env.SESSION_SECRET, {
							ended: true,
							...previousSessionId,
							kind: "email",
							pair: session.pair,
						}),
						"X-Session-Ended": "true",
					}
				: {}
		);
	}
	const pending = {
		email: r.start.email || email,
		expires_at: r.start.expires_at,
		ticket: r.start.claim_ticket,
	};
	const days = Math.max(
		1 / 1440,
		(Date.parse(pending.expires_at) - Date.now()) / 86_400_000
	);
	return json(
		{
			email: pending.email,
			expires_at: pending.expires_at,
			request_code: await emailLoginFingerprint(pending.ticket),
		},
		200,
		{
			"Set-Cookie": await sessionCookie(
				env.SESSION_SECRET,
				{ id: sessionId, pending },
				days
			),
		}
	);
}

async function authPostAuthEmailWait(
	req: Request,
	env: Env,
	session: Session | undefined,
	ctx?: ExecutionContext
) {
	const p = session?.pending;
	if (!p) {
		return fail(400, "No email sign-in in progress.");
	}
	if (Date.parse(p.expires_at) <= Date.now()) {
		return fail(410, "That link has expired. Send a new one.");
	}
	const limited = await rateLimitResponse(
		env.AUTH_RATE_LIMITER,
		env.SESSION_SECRET,
		"email-wait",
		requestIp(req)
	);
	if (limited) {
		return limited;
	}
	const sessionId = session.id ?? newSessionId();
	const peer = peerFor(req, sessionId);
	// Hot Aisle holds this request for up to 20 seconds while the link isn't approved yet
	const w = await waitEmailLogin(env, p.ticket, peer);
	if (w === "waiting") {
		return json({ done: false });
	}
	if (typeof w === "object") {
		return fail(410, w.failed);
	}
	const c = await completeEmailLogin(env, p.ticket, peer);
	if ("failed" in c) {
		return fail(410, c.failed, {
			"Set-Cookie": await sessionCookie(env.SESSION_SECRET, undefined),
			"X-Session-Ended": "true",
		});
	}
	const cred: Credential = { kind: "email", token: c.accessToken };
	const who = await whoIs(env, cred, peer);
	if (!who.ok) {
		const revoked = await logoutEmailSession(env, c.refreshToken, peer);
		return fail(who.status, "Could not verify this sign-in. Sign in again.", {
			"Set-Cookie": await sessionCookie(
				env.SESSION_SECRET,
				revoked
					? undefined
					: { ended: true, id: sessionId, kind: "email", pair: c }
			),
			"X-Session-Ended": "true",
		});
	}
	await deliverMeasurement(ctx, recordApproval(env, req, who.who.user));
	return json({ done: true, teams: who.who.teams, user: who.who.user }, 200, {
		"Set-Cookie": await sessionCookie(env.SESSION_SECRET, {
			id: sessionId,
			kind: "email",
			pair: c,
		}),
	});
}

async function authPostAuthSignout(
	req: Request,
	env: Env,
	session: Session | undefined
) {
	const headers = {
		"Set-Cookie": await sessionCookie(env.SESSION_SECRET, undefined),
		"X-Session-Ended": "true",
	};
	if (
		session?.pair &&
		!(await logoutEmailSession(
			env,
			session.pair.refreshToken,
			peerFor(req, session.id)
		))
	) {
		return fail(
			502,
			"Signed out in this browser, but remote revocation could not be confirmed.",
			headers
		);
	}
	return json({ ok: true }, 200, headers);
}

// ---------------------------------------------------------------- the Hot Aisle API

const FORWARD_HEADERS = ["Content-Type", "Accept"];

async function proxy(
	req: Request,
	env: Env,
	url: URL,
	cred: Credential,
	ctx?: ExecutionContext,
	sessionId?: string
): Promise<Response> {
	const path = url.pathname.slice("/api".length) + url.search;
	const read = req.method === "GET" || req.method === "HEAD";
	const limited = await rateLimitResponse(
		read ? env.API_READ_RATE_LIMITER : env.API_WRITE_RATE_LIMITER,
		env.SESSION_SECRET,
		read ? "api-read" : "api-write",
		read
			? `${cred.kind}\0${cred.token}\0${url.pathname}`
			: `${cred.kind}\0${cred.token}`
	);
	if (limited) {
		return limited;
	}
	const headers = new Headers();
	for (const h of FORWARD_HEADERS) {
		const v = req.headers.get(h);
		if (v) {
			headers.set(h, v);
		}
	}
	for (const [k, v] of Object.entries(authHeaders(cred))) {
		headers.set(k, v);
	}
	headers.set("User-Agent", `hotaisle-console/${env.VERSION ?? "dev"}`);
	const target = apiBase(env) + path;
	const peer = await clientPeerHeader({
		authorization: headers.get("Authorization"),
		clientIp: req.headers.get("CF-Connecting-IP"),
		method: req.method,
		privateKey: env.EMAIL_LOGIN_SIGNING_KEY,
		sessionId,
		target,
	});
	if (peer) {
		headers.set(CLIENT_PEER_HEADER, peer);
	}
	let r: Response;
	let boot: ReturnType<typeof bootSelection>;
	try {
		const body = read ? undefined : await readBody(req, MAX_API_BODY_BYTES);
		if (body === null) {
			return fail(413, "API request body is too large.");
		}
		if (env.ATTRIBUTION_QUEUE) {
			boot = bootSelection(req.method, url.pathname, body);
		}
		r = await send(env, target, {
			body,
			headers,
			method: req.method,
			redirect: "manual",
		});
	} catch {
		return fail(502, "Could not reach the Hot Aisle API.");
	}
	if (r.status >= 300 && r.status < 400) {
		return fail(502, "Unexpected upstream redirect.");
	}
	const usage = recordBoot(env.ATTRIBUTION_QUEUE, boot, r);
	const attribution = sendVerifiedEvent(
		env,
		req,
		url.pathname,
		r,
		cred,
		sessionId
	);
	await deliverMeasurement(ctx, attribution);
	await deliverMeasurement(ctx, usage);
	const out = new Response(r.body, {
		headers: {
			"Cache-Control": "no-store",
			"Content-Type": r.headers.get("Content-Type") ?? "application/json",
		},
		status: r.status,
	});
	return withHeaders(out);
}

function keyFromHeader(header: string | null): Credential | undefined {
	if (!(header && TOKEN_SCHEME_PATTERN.test(header))) {
		return undefined;
	}
	const token = header.replace(TOKEN_SCHEME_PATTERN, "");
	if (
		!token ||
		token.length > 4096 ||
		WHITESPACE_PATTERN.test(token) ||
		token.startsWith("ha_at_") ||
		token.startsWith("ha_rt_")
	) {
		return undefined;
	}
	return { kind: "key", token };
}
async function stateless(
	req: Request,
	env: Env,
	url: URL,
	authorization: string,
	ctx?: ExecutionContext
): Promise<Response> {
	const credential = keyFromHeader(authorization);
	if (!credential) {
		return fail(401, "Invalid API-key authorization header.");
	}
	return await proxy(req, env, url, credential, ctx);
}
