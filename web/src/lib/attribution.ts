import {
	ACCOUNT_PATH,
	CREATE_RENTAL,
	CREATE_TEAM,
	EVENT_PATH,
	MEASURE_HEADER,
	VISIT_HEADER,
	VISIT_PATTERN,
} from "../../../shared/attribution";

const STORAGE = "hotaisle-console:attribution-v1";
let activeVisit: string | null = null;
let locked = false;
const sent = new Set<string>();
let sawSignedOut = false;

function canMeasure() {
	try {
		const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
		return (
			location.hostname === "console.hotaisle.app" &&
			!nav.globalPrivacyControl &&
			nav.doNotTrack !== "1" &&
			!nav.webdriver &&
			localStorage.getItem("hotaisle:analytics") !== "denied"
		);
	} catch {
		return false;
	}
}

function selectVisit(visit: string | null) {
	if (visit !== activeVisit) {
		sent.clear();
		sawSignedOut = false;
		activeVisit = visit;
	}
	return visit;
}

// A sign-in elsewhere locks this tab. It must not delete the signing-in tab’s handoff.
export function lockTabAttribution() {
	locked = true;
	selectVisit(null);
}

export function clearAttribution() {
	selectVisit(null);
	try {
		localStorage.removeItem(STORAGE);
		sessionStorage.removeItem(STORAGE);
	} catch {
		// Storage can be unavailable in privacy mode.
	}
}

function migrateTabVisit() {
	const old = sessionStorage.getItem(STORAGE);
	if (!old) {
		return;
	}
	sessionStorage.removeItem(STORAGE);
	if (localStorage.getItem(STORAGE) !== null) {
		return;
	}
	const data: unknown = JSON.parse(old);
	if (
		data &&
		typeof data === "object" &&
		"visit" in data &&
		typeof data.visit === "string" &&
		VISIT_PATTERN.test(data.visit) &&
		"expires" in data &&
		typeof data.expires === "number" &&
		Number.isSafeInteger(data.expires) &&
		data.expires > Date.now()
	) {
		localStorage.setItem(STORAGE, data.visit);
	}
}

export function captureAttribution() {
	locked = false;
	const handoff =
		location.pathname === "/" && location.hash.startsWith("#ref=");
	const visit = location.hash.slice(5);
	if (handoff) {
		history.replaceState(
			history.state,
			"",
			location.pathname + location.search
		);
	}
	if (!canMeasure()) {
		clearAttribution();
		return;
	}
	try {
		if (!handoff) {
			migrateTabVisit();
			return;
		}
		clearAttribution();
		if (VISIT_PATTERN.test(visit)) {
			localStorage.setItem(STORAGE, visit);
		}
	} catch {
		// Malformed legacy data and unavailable storage must not block the console.
	}
}

function currentVisit(): string | null {
	if (!canMeasure()) {
		clearAttribution();
		return null;
	}
	if (locked) {
		return null;
	}
	try {
		const visit = localStorage.getItem(STORAGE);
		if (visit === null || VISIT_PATTERN.test(visit)) {
			return selectVisit(visit);
		}
	} catch {
		// Ignore malformed or unavailable storage.
	}
	clearAttribution();
	return null;
}

export function visitHeaders(
	method: string,
	path: string
): Record<string, string> {
	const account = method === "GET" && path === ACCOUNT_PATH;
	const approval =
		(method === "POST" && path === "/auth/email/wait") ||
		(method === "GET" && path === "/auth/key");
	const creation =
		method === "POST" && (path === CREATE_TEAM || CREATE_RENTAL.test(path));
	if (!(account || approval || creation)) {
		return {};
	}
	const visit = currentVisit();
	// A signed-in customer can return on another device without a handoff.
	// Explicitly gate this path too, including after an opt-out or a tab lock.
	if (creation && canMeasure() && !locked) {
		return {
			[MEASURE_HEADER]: "1",
			...(visit ? { [VISIT_HEADER]: visit } : {}),
		};
	}
	if (!(visit && (account || approval))) {
		return {};
	}
	return {
		[VISIT_HEADER]: visit,
		...(account && sawSignedOut ? { "X-Hot-Aisle-Sign-In": "1" } : {}),
	};
}

export function recordStep(kind: "console_loaded" | "launch_started") {
	const visit = currentVisit();
	if (!visit || sent.has(kind)) {
		return;
	}
	sent.add(kind);
	void fetch(EVENT_PATH, {
		method: "POST",
		credentials: "omit",
		referrerPolicy: "no-referrer",
		keepalive: true,
		headers: {
			"X-Requested-With": "hotaisle-console",
			[VISIT_HEADER]: visit,
			"X-Hot-Aisle-Event": kind,
		},
	}).catch(() => undefined);
}

export function consoleReady(signedIn: boolean) {
	if (!signedIn && currentVisit()) {
		sawSignedOut = true;
	}
	recordStep("console_loaded");
}
