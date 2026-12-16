import { describe, expect, it } from "vitest";
import {
	CLIENT_PEER_HEADER,
	clientPeerHeader,
	normalizeClientIp,
} from "../src/client-peer";
import type { Env } from "../src/hotaisle";
import entrypoint from "../src/index";
import { readSession, sessionCookie } from "../src/session";
import { TEST_EMAIL_LOGIN_KEY } from "./fixtures/email-login-identity";
import { rateLimitWindow } from "./fixtures/rate-limit";
import { fakeHotAisle } from "./fixtures/upstream";
import { env } from "./runtime";

// Public RFC 8032 test vector public key matching TEST_EMAIL_LOGIN_KEY.
const TEST_PUBLIC_KEY_HEX =
	"d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a";
const ORIGIN = "https://ui.test";
const BROWSER_IP = "198.51.100.42";
const SESSION_ID_HEX = /^[0-9a-f]{32}$/u;

interface ParsedPeer {
	clientId: string;
	ip: string;
	sessionId: string;
	timestamp: number;
}

function unbase64Url(value: string): Uint8Array<ArrayBuffer> {
	const padded = value
		.replaceAll("-", "+")
		.replaceAll("_", "/")
		.padEnd(Math.ceil(value.length / 4) * 4, "=");
	const raw = atob(padded);
	const out = new Uint8Array(new ArrayBuffer(raw.length));
	for (let i = 0; i < raw.length; i += 1) {
		out[i] = raw.charCodeAt(i);
	}
	return out;
}

async function verifyClientPeer(request: {
	headers: Headers;
	method: string;
	url: string;
}): Promise<ParsedPeer | null> {
	const header = request.headers.get(CLIENT_PEER_HEADER);
	if (!header) {
		return null;
	}
	const parts = header.split(" ");
	if (parts.length !== 5) {
		return null;
	}
	const [sigB64, clientId, stamp, ip, sessionId] = parts;
	const peer = `${clientId} ${stamp} ${ip} ${sessionId}`;
	const url = new URL(request.url);
	const message = [
		"hotmanager-client-peer-v1",
		request.method,
		`${url.pathname}${url.search}`,
		request.headers.get("Authorization") ?? "",
		peer,
	].join("\n");
	const keyBytes = new Uint8Array(new ArrayBuffer(32));
	for (let i = 0; i < 32; i += 1) {
		keyBytes[i] = Number.parseInt(
			TEST_PUBLIC_KEY_HEX.slice(i * 2, i * 2 + 2),
			16
		);
	}
	const key = await crypto.subtle.importKey("raw", keyBytes, "Ed25519", false, [
		"verify",
	]);
	const ok = await crypto.subtle.verify(
		"Ed25519",
		key,
		unbase64Url(sigB64),
		new TextEncoder().encode(message)
	);
	if (!ok) {
		return null;
	}
	return { clientId, ip, sessionId, timestamp: Number(stamp) };
}

describe("client peer attribution header", () => {
	it("signs method, path+query, authorization, client IP, and session ID", async () => {
		const target = "https://api.test/api/teams/lab/virtual_machines/?limit=5";
		const header = await clientPeerHeader({
			authorization: "Bearer ha_at_test",
			clientIp: "2001:db8::1",
			method: "GET",
			privateKey: TEST_EMAIL_LOGIN_KEY,
			sessionId: "0123456789abcdef0123456789abcdef",
			target,
		});
		expect(header).toBeDefined();
		const headers = new Headers({
			Authorization: "Bearer ha_at_test",
			[CLIENT_PEER_HEADER]: header ?? "",
		});
		const verified = await verifyClientPeer({
			headers,
			method: "GET",
			url: target,
		});
		expect(verified).toMatchObject({
			clientId: "hotaisle-console",
			ip: "2001:db8::1",
			sessionId: "0123456789abcdef0123456789abcdef",
		});
		expect(
			await verifyClientPeer({ headers, method: "POST", url: target })
		).toBeNull();
		expect(
			await verifyClientPeer({
				headers,
				method: "GET",
				url: "https://api.test/api/teams/lab/virtual_machines/?limit=6",
			})
		).toBeNull();
		const alteredAuth = new Headers(headers);
		alteredAuth.set("Authorization", "Bearer ha_at_other");
		expect(
			await verifyClientPeer({
				headers: alteredAuth,
				method: "GET",
				url: target,
			})
		).toBeNull();
	});

	it("normalizes valid IPv4/IPv6 addresses and falls back to '-' for invalid values", () => {
		expect(normalizeClientIp("198.51.100.7")).toBe("198.51.100.7");
		expect(normalizeClientIp("2001:db8::1")).toBe("2001:db8::1");
		expect(normalizeClientIp("::ffff:192.0.2.1")).toBe("::ffff:192.0.2.1");
		expect(normalizeClientIp("unknown")).toBe("-");
		expect(normalizeClientIp("198.51.100.7:443")).toBe("-");
		expect(normalizeClientIp("256.0.0.1")).toBe("-");
		expect(normalizeClientIp("")).toBe("-");
		expect(normalizeClientIp(null)).toBe("-");
	});

	it("omits the header when no signing key is configured", async () => {
		expect(
			await clientPeerHeader({
				clientIp: BROWSER_IP,
				method: "GET",
				target: "https://api.test/api/user/",
			})
		).toBeUndefined();
	});
});

describe("worker session peer attribution lifecycle", () => {
	it("carries one verified session ID and browser IP across login, API, refresh, and logout", async () => {
		const fake = fakeHotAisle(() => Date.now());
		const observed: Array<{ path: string; peer: ParsedPeer | null }> = [];
		const bindings: Env = {
			...env,
			API_READ_RATE_LIMITER: rateLimitWindow(120).binding,
			API_WRITE_RATE_LIMITER: rateLimitWindow(30).binding,
			AUTH_RATE_LIMITER: rateLimitWindow(60).binding,
			EMAIL_LOGIN_EMAIL_RATE_LIMITER: rateLimitWindow(5).binding,
			EMAIL_LOGIN_IP_RATE_LIMITER: rateLimitWindow(10).binding,
			UPSTREAM: {
				fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
					const request =
						input instanceof Request ? input : new Request(input, init);
					const url = new URL(request.url);
					observed.push({
						path: `${request.method} ${url.pathname}`,
						peer: await verifyClientPeer(request),
					});
					return fake.fetch(request);
				},
			} as unknown as Fetcher,
		};

		let cookie = "";
		async function call(
			method: string,
			path: string,
			body?: unknown,
			extraHeaders: Record<string, string> = {}
		) {
			const response = await entrypoint.fetch(
				new Request(ORIGIN + path, {
					body: body === undefined ? undefined : JSON.stringify(body),
					headers: {
						"CF-Connecting-IP": BROWSER_IP,
						"X-Requested-With": "hotaisle-console",
						...(cookie ? { Cookie: cookie } : {}),
						...extraHeaders,
					},
					method,
				}),
				bindings
			);
			const replacement = response.headers.get("Set-Cookie");
			if (replacement) {
				cookie = replacement.split(";")[0].endsWith("=")
					? ""
					: replacement.split(";")[0];
			}
			return response;
		}

		await fake.fetch(
			`https://api.test/api/__configure?${new URLSearchParams({
				access_in: "30",
				email: "peer@example.com",
			})}`
		);

		const start = await call("POST", "/auth/email/start", {
			email: "peer@example.com",
		});
		expect(start.status).toBe(200);
		const pendingSession = await readSession(
			new Request(ORIGIN, { headers: { Cookie: cookie } }),
			env.SESSION_SECRET
		);
		expect(pendingSession?.id).toMatch(SESSION_ID_HEX);
		const sessionId = pendingSession?.id ?? "";

		await fake.fetch(
			`https://api.test/api/__open?${new URLSearchParams({
				email: "peer@example.com",
			})}`
		);
		const wait = await call("POST", "/auth/email/wait");
		expect(wait.status).toBe(200);

		const statusText = await (await call("GET", "/auth/status")).text();
		expect(statusText).not.toContain(sessionId);

		// Access expires in 30s (within renewal window), so this /api call also refreshes.
		const apiCall = await call("GET", "/api/teams/lab/whoami/");
		expect(apiCall.status).toBe(200);

		const signout = await call("POST", "/auth/signout");
		expect(signout.status).toBe(200);

		expect(observed.map((entry) => entry.path)).toEqual([
			"POST /api/user/email/login/",
			"POST /api/user/email/wait/",
			"POST /api/user/email/complete/",
			"GET /api/user/",
			"POST /api/auth/token/",
			"GET /api/teams/lab/whoami/",
			"POST /api/auth/logout/",
		]);
		for (const entry of observed) {
			expect(entry.peer).toMatchObject({
				clientId: "hotaisle-console",
				ip: BROWSER_IP,
				sessionId,
			});
		}

		// Stateless API-key calls sign client IP with "-" for session ID.
		observed.length = 0;
		const keyCall = await call("GET", "/api/teams/lab/whoami/", undefined, {
			Authorization: "Token tok-alice",
		});
		expect(keyCall.status).toBe(200);
		expect(observed).toHaveLength(1);
		expect(observed[0].peer).toMatchObject({
			clientId: "hotaisle-console",
			ip: BROWSER_IP,
			sessionId: "-",
		});
	});

	it("accepts v2 cookies without an id and rejects invalid id characters", async () => {
		const validCookie = await sessionCookie(env.SESSION_SECRET, {
			pending: {
				email: "legacy@example.com",
				expires_at: new Date(Date.now() + 60_000).toISOString(),
				ticket: "t-1",
			},
		});
		const legacy = await readSession(
			new Request(ORIGIN, { headers: { Cookie: validCookie.split(";")[0] } }),
			env.SESSION_SECRET
		);
		expect(legacy?.pending?.email).toBe("legacy@example.com");
		expect(legacy?.id).toBeUndefined();

		const badCookie = await sessionCookie(env.SESSION_SECRET, {
			id: "bad/session id",
			pending: {
				email: "legacy@example.com",
				expires_at: new Date(Date.now() + 60_000).toISOString(),
				ticket: "t-2",
			},
		});
		const rejected = await readSession(
			new Request(ORIGIN, { headers: { Cookie: badCookie.split(";")[0] } }),
			env.SESSION_SECRET
		);
		expect(rejected).toBeUndefined();
	});
});
