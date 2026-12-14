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
	expect(sessionStorage.getItem(storageKey)).toContain(visit);
	expect(visitHeaders("GET", "/api/user/")).toEqual({
		"X-Hot-Aisle-Visit": visit,
	});
	expect(visitHeaders("POST", "/api/teams/lab/virtual_machines/")).toEqual({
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
	expect(sessionStorage.getItem(storageKey)).toBeNull();
	expect(visitHeaders("GET", "/api/user/")).toEqual({});
});
