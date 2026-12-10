import { afterEach, describe, expect, it, vi } from "vitest";
import type { APIError } from "./api";
import { api } from "./api";

afterEach(() => vi.unstubAllGlobals());

describe("API error message parsing", () => {
	it("falls back to RFC 9457 Problem Details title when detail is omitted", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue(
				new Response(
					JSON.stringify({
						status: 403,
						title: "Forbidden",
						type: "about:blank",
					}),
					{
						headers: { "Content-Type": "application/problem+json" },
						status: 403,
					}
				)
			)
		);
		await expect(api.user()).rejects.toMatchObject<Partial<APIError>>({
			message: "Forbidden",
			status: 403,
		});
	});

	it("prefers Problem Details detail over title when both are present", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue(
				new Response(
					JSON.stringify({
						detail: "Choose a different handle.",
						status: 409,
						title: "Conflict",
						type: "https://example.invalid/problems/conflict",
					}),
					{
						headers: { "Content-Type": "application/problem+json" },
						status: 409,
					}
				)
			)
		);
		await expect(api.user()).rejects.toMatchObject<Partial<APIError>>({
			message: "Choose a different handle.",
			status: 409,
		});
	});

	it("skips blank or non-string fields before falling back to title", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue(
				Response.json(
					{
						detail: "   ",
						error: true,
						status: 503,
						title: "Service Unavailable",
					},
					{ status: 503 }
				)
			)
		);
		await expect(api.user()).rejects.toMatchObject<Partial<APIError>>({
			message: "Service Unavailable",
			status: 503,
		});
	});

	it("preserves plain-text and legacy error payloads", async () => {
		vi.stubGlobal(
			"fetch",
			vi
				.fn()
				.mockResolvedValueOnce(
					Response.json({ error: "Invalid request" }, { status: 400 })
				)
				.mockResolvedValueOnce(
					new Response("Upstream timeout", { status: 502 })
				)
		);
		await expect(api.user()).rejects.toMatchObject<Partial<APIError>>({
			message: "Invalid request",
			status: 400,
		});
		await expect(api.user()).rejects.toMatchObject<Partial<APIError>>({
			message: "Upstream timeout",
			status: 502,
		});
	});
});
