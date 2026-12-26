import { expect, test } from "vitest";
import type { Env } from "../src/hotaisle";
import entrypoint from "../src/index";
import { env, worker } from "./runtime";

const origin = "https://ui.test";
const visit = "a".repeat(32);
const assignment = "195116dc-32ed-49e5-a738-5e2ad0cdd141";
const ACTOR_PATTERN = /^[a-f0-9]{64}$/u;

test("joins authenticated accounts and both kinds of reservation using only the upstream JSON", async () => {
	const events: unknown[] = [];
	const upstream: string[] = [];
	const metalId = "674d5b02-ed8f-4063-85a3-c742756486da";
	const vm = { deployment_id: assignment, name: "vm", status: "ready" };
	let result = Response.json(vm);
	const testEnv: Env = {
		...env,
		ATTRIBUTION_LIMIT: {
			limit: () => Promise.resolve({ success: true }),
		} as RateLimit,
		ATTRIBUTION_QUEUE: {
			send: (event) => {
				events.push(event);
				return Promise.resolve();
			},
		},
		UPSTREAM: {
			fetch: (input: RequestInfo | URL, init?: RequestInit) => {
				const req = new Request(input, init);
				upstream.push(`${req.method} ${new URL(req.url).pathname}`);
				expect(req.headers.get("X-Hot-Aisle-Visit")).toBeNull();
				if (req.method === "GET") {
					return Promise.resolve(
						Response.json({ user: { email: "alice@example.com" } })
					);
				}
				expect(req.headers.get("X-Hot-Aisle-Receipt")).toBeNull();
				expect(req.headers.get("X-Hot-Aisle-Assignment")).toBeNull();
				return Promise.resolve(result);
			},
		} as Fetcher,
	};
	const call = (
		method: string,
		path: string,
		extra: Record<string, string> = {}
	) =>
		entrypoint.fetch(
			new Request(origin + path, {
				method,
				headers: {
					Origin: origin,
					Authorization: "Token tok-alice",
					"X-Requested-With": "hotaisle-console",
					"X-Hot-Aisle-Visit": visit,
					...extra,
				},
			}),
			testEnv
		);
	const account = await call("GET", "/api/user/", {
		"X-Hot-Aisle-Sign-In": "1",
	});
	expect(account.status).toBe(200);
	expect(events).toMatchObject([{ kind: "sign_in_success", visit }]);
	expect(JSON.stringify(events)).not.toContain("alice@example.com");
	expect((events[0] as { actor: string }).actor).toMatch(ACTOR_PATTERN);
	const created = await call("POST", "/api/teams/lab/virtual_machines/");
	expect(created.status).toBe(200);
	expect(await created.json()).toEqual(vm);
	const server = { deployment_id: metalId, name: "server" };
	result = Response.json(server, { status: 201 });
	const createdMetal = await call("POST", "/api/teams/lab/bare_metal/", {
		"X-Hot-Aisle-Assignment": assignment,
		"X-Hot-Aisle-Receipt": "v1",
	});
	expect(createdMetal.status).toBe(201);
	expect(await createdMetal.json()).toEqual(server);
	expect(events.slice(1)).toEqual([
		{
			v: 1,
			kind: "rental_created",
			at: expect.any(Number),
			assignment,
			product: "vm",
			visit,
		},
		{
			v: 1,
			kind: "rental_created",
			at: expect.any(Number),
			assignment: metalId,
			product: "metal",
			visit,
		},
	]);
	expect(upstream).toEqual([
		"GET /api/user/",
		"POST /api/teams/lab/virtual_machines/",
		"POST /api/teams/lab/bare_metal/",
	]);
});

test.each([
	["missing", "{}", 200, {}],
	["malformed", "{", 200, {}],
	[
		"nested",
		JSON.stringify({ server: { deployment_id: assignment } }),
		201,
		{},
	],
	["array", JSON.stringify({ deployment_id: [assignment] }), 200, {}],
	["invalid", JSON.stringify({ deployment_id: "bad-id" }), 200, {}],
	[
		"nil",
		JSON.stringify({ deployment_id: "00000000-0000-0000-0000-000000000000" }),
		200,
		{},
	],
	["failed", JSON.stringify({ deployment_id: assignment }), 409, {}],
	[
		"oversize",
		JSON.stringify({
			deployment_id: assignment,
			data: "x".repeat(1024 * 1024),
		}),
		200,
		{},
	],
	[
		"privacy control",
		JSON.stringify({ deployment_id: assignment }),
		200,
		{ "Sec-GPC": "1" },
	],
	[
		"untagged",
		JSON.stringify({ deployment_id: assignment }),
		200,
		{ "X-Hot-Aisle-Visit": "" },
	],
] as const)(
	"skips %s attribution and returns the original create response once",
	async (_label, body, status, extra) => {
		const events: unknown[] = [];
		let attempts = 0;
		const response = await entrypoint.fetch(
			new Request(`${origin}/api/teams/lab/bare_metal/`, {
				method: "POST",
				headers: {
					Origin: origin,
					Authorization: "Token tok-alice",
					"X-Requested-With": "hotaisle-console",
					"X-Hot-Aisle-Visit": visit,
					"X-Hot-Aisle-Assignment": assignment,
					...extra,
				},
				body: JSON.stringify({ deployment_id: assignment }),
			}),
			{
				...env,
				ATTRIBUTION_QUEUE: {
					send: (event) => {
						events.push(event);
						return Promise.resolve();
					},
				},
				UPSTREAM: {
					fetch: (_input: RequestInfo | URL, _init?: RequestInit) => {
						attempts += 1;
						return Promise.resolve(
							new Response(body, {
								status,
								headers: { "X-Hot-Aisle-Assignment": assignment },
							})
						);
					},
				} as Fetcher,
			}
		);
		expect(attempts).toBe(1);
		expect(response.status).toBe(status);
		expect(await response.text()).toBe(body);
		expect(events).toEqual([]);
	}
);

test("accepts an empty console load POST across the Worker boundary", async () => {
	const response = await worker.default.fetch(`${origin}/api/attribution`, {
		method: "POST",
		headers: {
			Origin: origin,
			"Content-Length": "0",
			"X-Requested-With": "hotaisle-console",
			"X-Hot-Aisle-Visit": visit,
			"X-Hot-Aisle-Event": "console_loaded",
		},
		body: "",
	});
	expect(response.status).toBe(204);
});

test("accepts only same-origin, bounded console milestones", async () => {
	const events: unknown[] = [];
	const testEnv: Env = {
		...env,
		ATTRIBUTION_LIMIT: {
			limit: () => Promise.resolve({ success: true }),
		} as RateLimit,
		ATTRIBUTION_QUEUE: {
			send: (event) => {
				events.push(event);
				return Promise.resolve();
			},
		},
	};
	const send = (headers: Record<string, string>, body?: string) =>
		entrypoint.fetch(
			new Request(`${origin}/api/attribution`, {
				body,
				method: "POST",
				headers: {
					"X-Requested-With": "hotaisle-console",
					"X-Hot-Aisle-Visit": visit,
					...headers,
				},
			}),
			testEnv
		);
	expect((await send({ "X-Hot-Aisle-Event": "console_loaded" })).status).toBe(
		400
	);
	expect(
		(await send({ Origin: origin, "X-Hot-Aisle-Event": "rental_created" }))
			.status
	).toBe(400);
	expect(
		(await send({ Origin: origin, "X-Hot-Aisle-Event": "console_loaded" }))
			.status
	).toBe(204);
	const milestone = { Origin: origin, "X-Hot-Aisle-Event": "launch_started" };
	expect((await send(milestone, "x")).status).toBe(400);
	expect(
		(await send({ ...milestone, Origin: "https://other.test" }, "")).status
	).toBe(403);
	expect((await send({ ...milestone, "Sec-GPC": "1" }, "")).status).toBe(400);
	// A browser POST with Content-Length: 0 can arrive as a non-null, empty stream.
	expect((await send({ ...milestone, "Content-Length": "0" }, "")).status).toBe(
		204
	);
	expect(events).toMatchObject([
		{ kind: "console_loaded", visit },
		{ kind: "launch_started", visit },
	]);
});
