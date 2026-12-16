export const CLIENT_PEER_HEADER = "X-Hotmanager-Client-Peer";

const CLIENT_ID = "hotaisle-console";
const DOMAIN = "hotmanager-client-peer-v1";
const BASE64_KEY_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/u;
const BASE64_PADDING_PATTERN = /[=]+$/u;
const SESSION_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/u;
const IPV4_OCTET_PATTERN = /^(?:0|[1-9]\d{0,2})$/u;
const IPV6_GROUP_PATTERN = /^[0-9a-fA-F]{1,4}$/u;

const encoder = new TextEncoder();
const signingKeys = new Map<string, Promise<CryptoKey>>();

export interface PeerAttribution {
	clientIp?: string | null;
	sessionId?: string;
}

export function isValidSessionId(value: unknown): value is string {
	return typeof value === "string" && SESSION_ID_PATTERN.test(value);
}

function isValidIPv4(value: string): boolean {
	const parts = value.split(".");
	if (parts.length !== 4) {
		return false;
	}
	return parts.every(
		(part) => IPV4_OCTET_PATTERN.test(part) && Number(part) <= 255
	);
}

function isValidIPv6(value: string): boolean {
	if (!value.includes(":") || value.length > 45) {
		return false;
	}
	const halves = value.split("::");
	if (halves.length > 2) {
		return false;
	}
	const [leftRaw, rightRaw] = halves;
	const left = leftRaw ? leftRaw.split(":") : [];
	const right = rightRaw ? rightRaw.split(":") : [];
	const checkGroups = (groups: string[], allowTrailingIPv4: boolean) => {
		let count = 0;
		for (let i = 0; i < groups.length; i += 1) {
			const group = groups[i];
			if (allowTrailingIPv4 && i === groups.length - 1 && group.includes(".")) {
				if (!isValidIPv4(group)) {
					return -1;
				}
				count += 2;
				continue;
			}
			if (!IPV6_GROUP_PATTERN.test(group)) {
				return -1;
			}
			count += 1;
		}
		return count;
	};
	const leftCount = checkGroups(left, halves.length === 1);
	const rightCount = halves.length === 2 ? checkGroups(right, true) : 0;
	if (leftCount < 0 || rightCount < 0) {
		return false;
	}
	const total = leftCount + rightCount;
	return halves.length === 2 ? total < 8 : total === 8;
}

export function normalizeClientIp(raw: string | null | undefined): string {
	const trimmed = raw?.trim() ?? "";
	if (isValidIPv4(trimmed) || isValidIPv6(trimmed)) {
		return trimmed;
	}
	return "-";
}

function base64Url(bytes: Uint8Array): string {
	return btoa(String.fromCharCode(...bytes))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replace(BASE64_PADDING_PATTERN, "");
}

function importSigningKey(privateKey: string): Promise<CryptoKey> {
	const cached = signingKeys.get(privateKey);
	if (cached) {
		return cached;
	}
	const pending = crypto.subtle
		.importKey(
			"pkcs8",
			Uint8Array.from(atob(privateKey), (char) => char.charCodeAt(0)),
			"Ed25519",
			false,
			["sign"]
		)
		.catch((error: unknown) => {
			signingKeys.delete(privateKey);
			throw error;
		});
	signingKeys.set(privateKey, pending);
	return pending;
}

export async function clientPeerHeader(opts: {
	authorization?: string | null;
	clientIp?: string | null;
	method: string;
	privateKey?: string;
	sessionId?: string;
	target: string;
}): Promise<string | undefined> {
	if (
		!opts.privateKey ||
		opts.privateKey.length > 256 ||
		!BASE64_KEY_PATTERN.test(opts.privateKey)
	) {
		return undefined;
	}
	let url: URL;
	try {
		url = new URL(opts.target);
	} catch {
		return undefined;
	}
	if (!url.pathname.startsWith("/api/")) {
		return undefined;
	}
	const ip = normalizeClientIp(opts.clientIp);
	const session = isValidSessionId(opts.sessionId) ? opts.sessionId : "-";
	const timestamp = Math.floor(Date.now() / 1000);
	const peer = `${CLIENT_ID} ${timestamp} ${ip} ${session}`;
	const message = [
		DOMAIN,
		opts.method,
		`${url.pathname}${url.search}`,
		opts.authorization ?? "",
		peer,
	].join("\n");
	try {
		const key = await importSigningKey(opts.privateKey);
		const signature = new Uint8Array(
			await crypto.subtle.sign("Ed25519", key, encoder.encode(message))
		);
		return `${base64Url(signature)} ${peer}`;
	} catch {
		return undefined;
	}
}
