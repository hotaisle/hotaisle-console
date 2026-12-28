import { useCallback, useEffect, useState } from "react";

// Per-browser preferences. Credentials are managed separately by the key vault.
export type Image = "standard" | "vllm" | "custom";
export type Theme = "system" | "light" | "dark";
export type StatusMotion = "system" | "on" | "off";
export type SessionMinutes = 60 | 240 | 720 | 1440 | null;
export interface Prefs {
	fanMotion: boolean;
	image: Image;
	motionVersion: 1;
	notify: boolean; // desktop notification when a machine is ready
	sessionMinutes?: SessionMinutes;
	shortcuts: boolean;
	sound: boolean; // soft key clicks and a chime when a machine is ready
	statusMotion: StatusMotion;
	theme: Theme;
}

const KEY = "hotaisle-ui:prefs";
const DEFAULTS: Prefs = {
	fanMotion: true,
	image: "standard",
	motionVersion: 1,
	notify: false,
	shortcuts: true,
	sound: true,
	statusMotion: "on",
	theme: "system",
};

function normalizeSessionMinutes(value: unknown): Prefs["sessionMinutes"] {
	switch (value) {
		case 60:
		case 240:
		case 720:
		case 1440:
		case null:
			return value;
		default:
			return undefined;
	}
}

export function resolveSessionMinutes(
	minutes: Prefs["sessionMinutes"],
	usingAPIKey: boolean
): SessionMinutes {
	if (minutes !== undefined) {
		return minutes;
	}
	// Email sessions already expire on the server; unlocked API keys do not.
	return usingAPIKey ? 60 : null;
}

function read(): Prefs {
	try {
		const stored = JSON.parse(localStorage.getItem(KEY) || "{}");
		const saved = {
			...DEFAULTS,
			...stored,
		} as Omit<Prefs, "sessionMinutes" | "statusMotion"> & {
			customURL?: string;
			sessionMinutes: unknown;
			statusMotion: StatusMotion | boolean;
		};
		saved.customURL = undefined;
		saved.fanMotion = saved.fanMotion !== false;
		saved.sessionMinutes = normalizeSessionMinutes(saved.sessionMinutes);
		saved.shortcuts = saved.shortcuts !== false;
		if (saved.theme !== "light" && saved.theme !== "dark") {
			saved.theme = "system";
		}
		// Older automatic defaults now opt in; retain explicit Off and newer System choices.
		if (saved.statusMotion === false) {
			saved.statusMotion = "off";
		} else if (
			saved.statusMotion !== "off" &&
			!(saved.statusMotion === "system" && stored.motionVersion === 1)
		) {
			saved.statusMotion = "on";
		}
		saved.motionVersion = 1;
		return saved as Prefs;
	} catch {
		return DEFAULTS;
	}
}

const listeners = new Set<(p: Prefs) => void>();
let current = read();

if (typeof window !== "undefined") {
	window.addEventListener("storage", (event) => {
		if (event.key !== KEY && event.key !== null) {
			return;
		}
		current = read();
		applyTheme(current.theme);
		applyStatusMotion(current.statusMotion);
		for (const listener of listeners) {
			listener(current);
		}
	});
}

export const getPrefs = () => current;

function persistPrefs(prefs: Prefs) {
	const previous = JSON.parse(localStorage.getItem(KEY) || "{}");
	const legacy =
		typeof previous.customURL === "string"
			? { customURL: previous.customURL }
			: {};
	localStorage.setItem(KEY, JSON.stringify({ ...prefs, ...legacy }));
}

function applyPrefs(prefs: Prefs) {
	current = prefs;
	applyStatusMotion(current.statusMotion);
	for (const listener of listeners) {
		listener(current);
	}
}

function mergePrefs(patch: Partial<Prefs>) {
	const next = { ...current, ...patch };
	next.sessionMinutes = normalizeSessionMinutes(next.sessionMinutes);
	return next;
}

export function setPrefs(patch: Partial<Prefs>) {
	const next = mergePrefs(patch);
	try {
		persistPrefs(next);
	} catch {
		/* private mode: keep it for this session */
	}
	applyPrefs(next);
}

export function savePrefs(patch: Partial<Prefs>) {
	const next = mergePrefs(patch);
	persistPrefs(next);
	applyPrefs(next);
}

export function usePrefs(): [Prefs, (patch: Partial<Prefs>) => void] {
	const [p, setP] = useState(current);
	useEffect(() => {
		listeners.add(setP);
		return () => {
			listeners.delete(setP);
		};
	}, []);
	return [p, useCallback(setPrefs, [])];
}

export function applyTheme(t: Theme) {
	const root = document.documentElement;
	const meta = document.querySelector('meta[name="color-scheme"]');
	meta?.setAttribute("content", t === "system" ? "light dark" : t);
	if (t === "system") {
		delete root.dataset.theme;
	} else {
		root.dataset.theme = t;
	}
}

export function applyStatusMotion(preference: StatusMotion) {
	const root = document.documentElement;
	if (root.dataset.statusMotion !== preference) {
		root.dataset.statusMotion = preference;
	}
}

export const VLLM_URL =
	"https://raw.githubusercontent.com/hotaisle/cloud-init-templates/master/vllm-docker.yaml";
export const IMAGES: Record<Image, { name: string; note: string }> = {
	custom: {
		name: "Custom cloud-init",
		note: "Runs your user-data file on first boot. Takes a few extra minutes.",
	},
	standard: {
		name: "Standard image",
		note: "Hot Aisle's default VM. Ready as soon as it boots.",
	},
	vllm: {
		name: "vLLM server",
		note: "Hot Aisle's cloud-init template starts vLLM in Docker. Takes a few extra minutes.",
	},
};
