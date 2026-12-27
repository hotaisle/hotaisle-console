import { afterEach, expect, test, vi } from "vitest";
import {
	captureAttribution,
	clearAttribution,
	consoleReady,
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
