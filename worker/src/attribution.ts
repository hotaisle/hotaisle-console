import {
	ACCOUNT_PATH,
	CREATE_RENTAL,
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
		user?: { email?: unknown };
		deployment_id?: unknown;
	} | null;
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

async function accountKey(secret: string, email: string) {
	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"]
	);
	const bytes = new Uint8Array(
		await crypto.subtle.sign(
			"HMAC",
			key,
			encoder.encode(`attribution-user-v1\0${email.trim().toLowerCase()}`)
		)
	);
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
		""
	);
}

export async function verifiedEvent(
	env: Env,
	req: Request,
	path: string,
	response: Response
) {
	const visit = visitFrom(req);
	if (!(visit && response.ok)) {
		return null;
	}
	const at = Date.now();
	const product = rentalProduct(req.method, path);
	if (!(product || (req.method === "GET" && path === ACCOUNT_PATH))) {
		return null;
	}
	const fields = await responseFields(response).catch(() => null);
	if (!product) {
		if (
			typeof fields?.user?.email !== "string" ||
			!fields.user.email.includes("@")
		) {
			return null;
		}
		return {
			v: 1,
			visit,
			at,
			kind:
				req.headers.get("X-Hot-Aisle-Sign-In") === "1"
					? "sign_in_success"
					: "account_ready",
			actor: await accountKey(env.SESSION_SECRET, fields.user.email),
		};
	}
	const assignment = fields?.deployment_id;
	if (typeof assignment === "string" && ASSIGNMENT_PATTERN.test(assignment)) {
		return {
			v: 1,
			visit,
			at,
			kind: "rental_created",
			assignment: assignment.toLowerCase(),
			product,
		};
	}
	return null;
}
