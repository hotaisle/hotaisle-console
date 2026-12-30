import { afterEach, expect, test, vi } from "vitest";
import {
	captureAttribution,
	clearAttribution,
	consoleReady,
	lockTabAttribution,
	recordStep,
	visitHeaders,
} from "./attribution";

const visit = "a".repeat(32);
const storageKey = "hotaisle-console:attribution-v1";

afterEach(() => {
	clearAttribution();
	localStorage.removeItem("hotaisle:analytics");
});

test("removes the handoff fragment, limits propagation to account and create requests, and clears on sign-out", () => {
	const target = {
		hostname: "console.hotaisle.app",
		pathname: "/",
		search: "",
		hash: `#ref=${visit}`,
	};
	vi.stubGlobal("location", target);
	const replaced = vi.spyOn(history, "replaceState").mockImplementation(() => {
		target.hash = "";
	});
	vi.stubGlobal(
		"fetch",
		vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
	);
	captureAttribution();
	expect(replaced).toHaveBeenCalledWith(history.state, "", "/");
	expect(target.hash).toBe("");
	expect(localStorage.getItem(storageKey)).toBe(visit);
	sessionStorage.clear();
	vi.setSystemTime(Date.UTC(2042, 0, 1));
	captureAttribution();
	expect(visitHeaders("GET", "/api/user/")).toEqual({
		"X-Hot-Aisle-Visit": visit,
	});
	expect(visitHeaders("POST", "/api/teams/lab/virtual_machines/")).toEqual({
		"X-Hot-Aisle-Measure": "1",
		"X-Hot-Aisle-Visit": visit,
	});
	expect(visitHeaders("POST", "/api/credits/")).toEqual({});
	consoleReady(false);
	expect(visitHeaders("GET", "/api/user/")).toEqual({
		"X-Hot-Aisle-Visit": visit,
		"X-Hot-Aisle-Sign-In": "1",
	});
	clearAttribution();
	expect(visitHeaders("GET", "/api/user/")).toEqual({});
});

test("a website-only activation never overwrites a previous tagged handoff", () => {
	const target = {
		hostname: "console.hotaisle.app",
		pathname: "/",
		search: "?gpus=2",
		hash: `#via=${visit}`,
	};
	vi.stubGlobal("location", target);
	const replace = vi.spyOn(history, "replaceState").mockImplementation(() => {
		target.hash = "";
	});
	sessionStorage.setItem(storageKey, "invalid");
	captureAttribution();
	expect(replace).toHaveBeenCalledWith(history.state, "", "/?gpus=2");
	expect(localStorage.getItem(storageKey)).toBe(visit);
	sessionStorage.clear();
	captureAttribution();
	expect(visitHeaders("GET", "/api/user/")).toEqual({
		"X-Hot-Aisle-Visit": visit,
	});
	const tagged = "c".repeat(32);
	target.hash = `#ref=${tagged}`;
	captureAttribution();
	target.hash = `#via=${visit}`;
	captureAttribution();
	expect(localStorage.getItem(storageKey)).toBe(tagged);
	expect(target.hash).toBe("");
	localStorage.setItem("hotaisle:analytics", "denied");
	target.hash = `#via=${visit}`;
	captureAttribution();
	expect(localStorage.getItem(storageKey)).toBeNull();
	expect(target.hash).toBe("");
});

test.each([
	{ scenario: "network", retry: true },
	{ scenario: "timeout", status: 408, retry: true },
	{ scenario: "unavailable", status: 503, retry: true },
	{ scenario: "denied", status: 503, retry: false },
	{ scenario: "lock", status: 503, retry: false },
	{ scenario: "new visit", status: 503, retry: false },
	{ scenario: "rate limit", status: 429, retry: false },
	{ scenario: "invalid", status: 400, retry: false },
	{ scenario: "cleared", status: 503, retry: false },
])(
	"retries a transient page milestone once while the same visit is eligible: $scenario",
	async ({ scenario, status, retry }) => {
		vi.useFakeTimers();
		try {
			vi.stubGlobal("location", {
				hostname: "console.hotaisle.app",
				pathname: "/",
				hash: "",
			});
			captureAttribution();
			localStorage.setItem(storageKey, visit);
			const send = vi.fn();
			if (status === undefined) {
				send.mockRejectedValue(new Error("offline"));
			} else {
				send.mockResolvedValue(new Response(null, { status }));
			}
			vi.stubGlobal("fetch", send);
			consoleReady(false);
			consoleReady(false);
			await vi.advanceTimersByTimeAsync(0);
			expect(send).toHaveBeenCalledTimes(1);
			if (scenario === "denied") {
				localStorage.setItem("hotaisle:analytics", "denied");
			}
			if (scenario === "new visit") {
				localStorage.setItem(storageKey, "b".repeat(32));
			}
			if (scenario === "lock") {
				lockTabAttribution();
			}
			if (scenario === "cleared") {
				clearAttribution();
				localStorage.setItem(storageKey, visit);
			}
			await vi.advanceTimersByTimeAsync(5000);
			if (retry) {
				consoleReady(false);
			}
			expect(send).toHaveBeenCalledTimes(retry ? 2 : 1);
			expect(send.mock.calls[1]).toEqual(
				retry ? send.mock.calls[0] : undefined
			);
		} finally {
			vi.useRealTimers();
		}
	}
);

test("retries a launch milestone independently of a successful console load", async () => {
	vi.useFakeTimers();
	try {
		vi.stubGlobal("location", {
			hostname: "console.hotaisle.app",
			pathname: "/",
			hash: "",
		});
		captureAttribution();
		localStorage.setItem(storageKey, visit);
		const send = vi
			.fn()
			.mockResolvedValueOnce(new Response(null, { status: 204 }))
			.mockResolvedValueOnce(new Response(null, { status: 503 }))
			.mockResolvedValue(new Response(null, { status: 204 }));
		vi.stubGlobal("fetch", send);
		consoleReady(true);
		recordStep("launch_started");
		await vi.advanceTimersByTimeAsync(1000);
		recordStep("launch_started");
		expect(send).toHaveBeenCalledTimes(3);
		expect(send).toHaveBeenLastCalledWith(
			"/api/attribution",
			expect.objectContaining({
				headers: expect.objectContaining({
					"X-Hot-Aisle-Event": "launch_started",
					"X-Hot-Aisle-Visit": visit,
				}),
			})
		);
	} finally {
		vi.useRealTimers();
	}
});

test("honors the local analytics denial before storing a handoff", () => {
	vi.stubGlobal("location", {
		hostname: "console.hotaisle.app",
		pathname: "/",
		search: "",
		hash: `#ref=${visit}`,
	});
	vi.spyOn(history, "replaceState").mockImplementation(() => undefined);
	localStorage.setItem("hotaisle:analytics", "denied");
	captureAttribution();
	expect(localStorage.getItem(storageKey)).toBeNull();
	expect(visitHeaders("GET", "/api/user/")).toEqual({});
});

test("a later handoff resets milestones and a different tab cannot leave stale sign-in state", () => {
	const target = {
		hostname: "console.hotaisle.app",
		pathname: "/",
		hash: `#ref=${visit}`,
		search: "",
	};
	vi.stubGlobal("location", target);
	vi.spyOn(history, "replaceState").mockImplementation(() => {
		target.hash = "";
	});
	const send = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
	vi.stubGlobal("fetch", send);
	captureAttribution();
	consoleReady(false);
	consoleReady(false);
	expect(send).toHaveBeenCalledTimes(1);
	const next = "c".repeat(32);
	localStorage.setItem(storageKey, next);
	expect(visitHeaders("GET", "/api/user/")).toEqual({
		"X-Hot-Aisle-Visit": next,
	});
	consoleReady(true);
	expect(send).toHaveBeenCalledTimes(2);
	target.hash = "#ref=invalid";
	captureAttribution();
	expect(target.hash).toBe("");
	expect(visitHeaders("POST", "/api/teams/lab/bare_metal/")).toEqual({
		"X-Hot-Aisle-Measure": "1",
	});
	expect(localStorage.getItem(storageKey)).toBeNull();
});

test("a later opt-out removes saved attribution even after analytics is re-enabled", () => {
	vi.stubGlobal("location", {
		hostname: "console.hotaisle.app",
		pathname: "/",
		hash: "",
	});
	localStorage.setItem(storageKey, visit);
	localStorage.setItem("hotaisle:analytics", "denied");
	captureAttribution();
	localStorage.removeItem("hotaisle:analytics");
	expect(visitHeaders("GET", "/api/user/")).toEqual({});
	expect(localStorage.getItem(storageKey)).toBeNull();
});

test("a return can link a creation without restoring a logged-out visit, subject to privacy", () => {
	vi.stubGlobal("location", {
		hostname: "console.hotaisle.app",
		pathname: "/",
		hash: "",
	});
	captureAttribution();
	expect(visitHeaders("POST", "/api/teams/")).toEqual({
		"X-Hot-Aisle-Measure": "1",
	});
	expect(visitHeaders("GET", "/api/user/")).toEqual({});
	localStorage.setItem(storageKey, visit);
	expect(visitHeaders("POST", "/auth/email/wait")).toEqual({
		"X-Hot-Aisle-Visit": visit,
	});
	localStorage.setItem("hotaisle:analytics", "denied");
	expect(visitHeaders("POST", "/api/teams/")).toEqual({});
	expect(visitHeaders("POST", "/api/teams/lab/bare_metal/")).toEqual({});
});

test("migrates a live tab reference once and never restores it after logout", () => {
	vi.stubGlobal("location", {
		hostname: "console.hotaisle.app",
		pathname: "/",
		hash: "",
	});
	sessionStorage.setItem(
		storageKey,
		JSON.stringify({ visit, expires: Date.now() + 1000 })
	);
	captureAttribution();
	expect(sessionStorage.getItem(storageKey)).toBeNull();
	expect(localStorage.getItem(storageKey)).toBe(visit);
	clearAttribution();
	captureAttribution();
	expect(visitHeaders("GET", "/api/user/")).toEqual({});
});
