export interface SSHHostKeys {
	host_keys: {
		fingerprint: string;
		public_key: string;
		type: string;
	}[];
	observed_at: string;
}

const HOST_KEY_TYPE =
	/^(?:ssh-ed25519|ecdsa-sha2-nistp(?:256|384|521)|ssh-rsa)$/u;
// Match the SDK's 16 KiB maximum after Base64 encoding.
const MAX_ENCODED_KEY_LENGTH = Math.ceil((16 * 1024) / 3) * 4;

// A known_hosts line must contain exactly one key, matching the fingerprint
// shown alongside it. This checks consistency, not the server's identity.
async function matchesFingerprint(key: SSHHostKeys["host_keys"][number]) {
	if (
		typeof key.type !== "string" ||
		!HOST_KEY_TYPE.test(key.type) ||
		typeof key.public_key !== "string" ||
		key.public_key.length > MAX_ENCODED_KEY_LENGTH
	) {
		return false;
	}
	const raw = atob(key.public_key);
	// SSH wire keys start with a uint32-length-prefixed algorithm name.
	const prefix = String.fromCharCode(0, 0, 0, key.type.length) + key.type;
	if (!raw.startsWith(prefix) || btoa(raw) !== key.public_key) {
		return false;
	}
	const bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0));
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	const encoded = btoa(String.fromCharCode(...new Uint8Array(digest)));
	return key.fingerprint === `SHA256:${encoded.slice(0, -1)}`;
}

export async function checkedHostKeys(data: SSHHostKeys) {
	if (
		typeof data.observed_at !== "string" ||
		!Number.isFinite(Date.parse(data.observed_at)) ||
		!Array.isArray(data.host_keys) ||
		!data.host_keys.length ||
		(await Promise.all(data.host_keys.map(matchesFingerprint))).includes(false)
	) {
		throw new Error("Invalid SSH host key observation.");
	}
	return data;
}
