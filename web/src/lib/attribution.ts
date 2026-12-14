import {
	ACCOUNT_PATH,
	CREATE_RENTAL,
	EVENT_PATH,
	VISIT_HEADER,
	VISIT_PATTERN,
} from "../../../shared/attribution";

const STORAGE = "hotaisle-console:attribution-v1";
const MAX_AGE = 2 * 60 * 60 * 1000;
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

export function clearAttribution() {
	sent.clear();
	sawSignedOut = false;
	try {
		sessionStorage.removeItem(STORAGE);
	} catch {
		// Storage can be unavailable in privacy mode.
	}
}

export function captureAttribution() {
	if (location.pathname === "/" && location.hash.startsWith("#ref=")) {
		const visit = location.hash.slice(5);
		history.replaceState(
			history.state,
			"",
			location.pathname + location.search
		);
		if (VISIT_PATTERN.test(visit) && canMeasure()) {
			try {
				sessionStorage.setItem(
					STORAGE,
					JSON.stringify({ visit, expires: Date.now() + MAX_AGE })
				);
			} catch {
				// The console still opens normally.
			}
		}
	}
}

function currentVisit() {
	if (!canMeasure()) {
		clearAttribution();
		return null;
	}
	try {
		const data = JSON.parse(sessionStorage.getItem(STORAGE) ?? "null");
		if (
			data &&
			VISIT_PATTERN.test(data.visit) &&
			Number.isSafeInteger(data.expires) &&
			Date.now() < data.expires
		) {
			return data.visit as string;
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
	const visit = currentVisit();
	if (
		!(
			visit &&
			((method === "GET" && path === ACCOUNT_PATH) ||
				(method === "POST" && CREATE_RENTAL.test(path)))
		)
	) {
		return {};
	}
	return {
		[VISIT_HEADER]: visit,
		...(method === "GET" && path === ACCOUNT_PATH && sawSignedOut
			? { "X-Hot-Aisle-Sign-In": "1" }
			: {}),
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
	if (!signedIn) {
		sawSignedOut = true;
	}
	recordStep("console_loaded");
}
