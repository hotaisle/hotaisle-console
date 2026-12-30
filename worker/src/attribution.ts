import {
	ACCOUNT_PATH,
	CREATE_RENTAL,
	CREATE_TEAM,
	MEASURE_HEADER,
	VISIT_HEADER,
	VISIT_PATTERN,
} from "../../shared/attribution";
import type { Env } from "./hotaisle";

const ASSIGNMENT_PATTERN =
	/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu;
const MAX_RESPONSE_BYTES = 1024 * 1024;

// Read a bounded copy. The caller still owns the complete upstream response.
async function responseFields(response: Response) {
	if (Number(response.headers.get("Content-Length")) > MAX_RESPONSE_BYTES) {
		return null;
	}
	const { body } = response.clone();
	if (!body) {
		return null;
	}
	const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });
	let text = "";
	let size = 0;
	for await (const chunk of body.values({ preventCancel: true })) {
		size += chunk.byteLength;
		if (size > MAX_RESPONSE_BYTES) {
			break;
		}
		text += decoder.decode(chunk, { stream: true });
	}
	if (size > MAX_RESPONSE_BYTES) {
		// Waiting for both sides of the tee here would stall the proxy.
		void body.cancel().catch(() => undefined);
		return null;
	}
	return JSON.parse(text + decoder.decode()) as {
		user?: { email?: unknown; created?: unknown };
		handle?: unknown;
		deployment_id?: unknown;
	} | null;
}

export async function hasAssignment(response: Response) {
	const assignment = (await responseFields(response))?.deployment_id;
	return typeof assignment === "string" && ASSIGNMENT_PATTERN.test(assignment);
}

export function visitFrom(req: Request) {
	if (req.headers.get("Sec-GPC") === "1" || req.headers.get("DNT") === "1") {
		return null;
	}
	const visit = req.headers.get(VISIT_HEADER);
	return visit && VISIT_PATTERN.test(visit) ? visit : null;
}

function rentalProduct(method: string, path: string) {
	if (method !== "POST" || !CREATE_RENTAL.test(path)) {
		return null;
	}
	return path.endsWith("/bare_metal/") ? "metal" : "vm";
}

const encoder = new TextEncoder();
const teamHandle = /^[a-zA-Z0-9._-]{1,100}$/u;
const createdTime =
	/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/u;

function hex(input: ArrayBuffer) {
	return Array.from(new Uint8Array(input), (byte) =>
		byte.toString(16).padStart(2, "0")
	).join("");
}

interface Identity {
	created?: unknown;
	email?: unknown;
}

async function identity(secret: string, user?: Identity) {
	if (typeof user?.email !== "string" || !user.email.includes("@")) {
		return null;
	}
	const email = user.email.trim().toLowerCase();
	const registeredAt =
		typeof user.created === "string" && createdTime.test(user.created)
			? Date.parse(user.created)
			: Number.NaN;
	const verified =
		Number.isSafeInteger(registeredAt) &&
		registeredAt > 0 &&
		registeredAt <= Date.now() + 60_000;
	const key = await crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"]
	);
	// Legacy responses still count account visits, but cannot create an acquisition.
	const value = verified
		? `attribution-user-v2\0${registeredAt}\0${email}`
		: `attribution-user-v1\0${email}`;
	const actor = hex(
		await crypto.subtle.sign("HMAC", key, encoder.encode(value))
	);
	return verified ? { actor, registeredAt } : { actor };
}

async function accountEvent(
	env: Env,
	visit: string,
	user: Identity | undefined,
	signedIn: boolean
) {
	const verified = await identity(env.SESSION_SECRET, user);
	return (
		verified && {
			v: 1,
			visit,
			at: Date.now(),
			kind: signedIn ? "sign_in_success" : "account_ready",
			...verified,
		}
	);
}

// Also emit at successful approval. The client can close before the next /api/user/ request.
export async function recordApproval(env: Env, req: Request, user: Identity) {
	const visit = visitFrom(req);
	if (!(env.ATTRIBUTION_QUEUE && visit)) {
		return;
	}
	try {
		const event = await accountEvent(env, visit, user, true);
		if (event) {
			await env.ATTRIBUTION_QUEUE.send(event);
		}
	} catch {
		// An analytics outage must never fail an approved sign-in.
	}
}

function allowReturn(req: Request) {
	return (
		req.headers.get(MEASURE_HEADER) === "1" &&
		req.headers.get("Sec-GPC") !== "1" &&
		req.headers.get("DNT") !== "1"
	);
}

async function creator(
	env: Env,
	verifiedUser: () => Promise<Identity | undefined>,
	visit: string | null
) {
	const verified = await identity(env.SESSION_SECRET, await verifiedUser());
	if (!verified?.registeredAt) {
		return;
	}
	// Repeat signup evidence only on an existing handoff. This can recover
	// a dropped sign-in event without exposing account timestamps on direct returns.
	return visit ? verified : { actor: verified.actor };
}

export async function verifiedEvent(
	env: Env,
	req: Request,
	path: string,
	response: Response,
	verifiedUser: () => Promise<Identity | undefined>
) {
	if (!response.ok) {
		return null;
	}
	const visit = visitFrom(req);
	if (req.method === "GET" && path === ACCOUNT_PATH && visit) {
		const fields = await responseFields(response);
		return accountEvent(
			env,
			visit,
			fields?.user,
			req.headers.get("X-Hot-Aisle-Sign-In") === "1"
		);
	}
	const product = rentalProduct(req.method, path);
	const team = req.method === "POST" && path === CREATE_TEAM;
	const measure = allowReturn(req);
	if (!((product || team) && (visit || measure))) {
		return null;
	}
	const at = Date.now();
	const fields = await responseFields(response);
	if (
		team &&
		measure &&
		typeof fields?.handle === "string" &&
		teamHandle.test(fields.handle)
	) {
		const account = await creator(env, verifiedUser, visit);
		const key = hex(
			await crypto.subtle.digest(
				"SHA-256",
				encoder.encode(`team-acquisition-v1/${fields.handle}`)
			)
		);
		if (!account) {
			return null;
		}
		return {
			v: 1,
			kind: "team_created",
			...account,
			at,
			team: key,
			...(visit ? { visit } : {}),
		};
	}
	const assignment = fields?.deployment_id;
	if (
		!(
			product &&
			typeof assignment === "string" &&
			ASSIGNMENT_PATTERN.test(assignment)
		)
	) {
		return null;
	}
	const account = measure
		? await creator(env, verifiedUser, visit).catch(() => undefined)
		: undefined;
	if (!(visit || account)) {
		return null;
	}
	return {
		v: 1,
		at,
		kind: "rental_created",
		product,
		assignment: assignment.toLowerCase(),
		...(visit ? { visit } : {}),
		...account,
	};
}
