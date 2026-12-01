import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import {
	creditPurchaseError,
	dollarCents,
	formatDollarInput,
	rebillSettings,
	rebillValidation,
} from "./auto-rebill";

afterEach(() => vi.unstubAllGlobals());
describe("automatic rebill amounts", () => {
	it.each([
		["0.29", 29],
		["25", 2500],
		["25.", 2500],
		["999999.99", 99_999_999],
	])("converts %s exactly into cents", (dollars, cents) =>
		expect(dollarCents(dollars)).toBe(cents)
	);
	it.each(["", "-5", "1e3", "2.999", "Infinity", "9007199254740992"])(
		"rejects invalid dollar values: %s",
		(value) => expect(dollarCents(value)).toBeUndefined()
	);
	it("formats dollar inputs without trailing zero cents", () => {
		expect(formatDollarInput(5000)).toBe("50");
		expect(formatDollarInput(12_529)).toBe("125.29");
		expect(formatDollarInput(10_050)).toBe("100.50");
	});
	it("validates one-time credit purchase minimums and maximums", () => {
		expect(creditPurchaseError("20")).toBeUndefined();
		expect(creditPurchaseError("250.50")).toBeUndefined();
		expect(creditPurchaseError("999999.99")).toBeUndefined();
		expect(creditPurchaseError("19.99")).toContain("$20");
		expect(creditPurchaseError("1000000")).toContain("$999,999.99");
		expect(creditPurchaseError("")).toContain("$20");
	});
	it("validates the API minimums and cap without silently rounding", () => {
		expect(
			rebillValidation({ amount: "24.99", cap: "20", threshold: "4.99" })
				?.fields
		).toEqual({
			amount: expect.any(String),
			cap: expect.any(String),
			threshold: expect.any(String),
		});
		expect(() =>
			rebillSettings({ amount: "25", cap: "24.99", threshold: "5" })
		).toThrow();
		expect(rebillSettings({ amount: "25", cap: "25", threshold: "5" })).toEqual(
			{
				monthly_cap_cents: 2500,
				rebill_amount_cents: 2500,
				threshold_cents: 500,
			}
		);
	});
});
describe("automatic rebill API contract", () => {
	it("uses the encoded team, exact cents, and same-origin authenticated transport", async () => {
		const settings = {
			monthly_cap_cents: 100_000,
			rebill_amount_cents: 10_025,
			threshold_cents: 5000,
		};
		const pending = {
			can_resume_setup: true,
			enabled: false,
			pending_settings: settings,
			setup_pending: true,
		};
		const checkout = {
			checkout_url: "https://checkout.stripe.com/test",
			expires_at: "2030-01-01",
		};
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(Response.json(pending))
			.mockResolvedValueOnce(Response.json(checkout))
			.mockResolvedValueOnce(Response.json(checkout))
			.mockResolvedValue(new Response(null, { status: 204 }));
		vi.stubGlobal("fetch", fetch);
		await expect(api.autoRebill("lab/team")).resolves.toMatchObject(pending);
		await api.setupAutoRebill("lab/team", settings);
		await expect(api.resumeAutoRebillSetup("lab/team")).resolves.toEqual(
			checkout
		);
		await api.updateAutoRebill("lab/team", settings);
		await api.disableAutoRebill("lab/team");
		for (const [index, [method, suffix]] of [
			["GET", ""],
			["POST", ""],
			["GET", "setup/"],
			["PATCH", ""],
			["DELETE", ""],
		].entries()) {
			expect(fetch).toHaveBeenNthCalledWith(
				index + 1,
				`/api/teams/lab%2Fteam/auto-rebill/${suffix}`,
				expect.objectContaining({
					body:
						method === "POST" || method === "PATCH"
							? JSON.stringify(settings)
							: undefined,
					credentials: "same-origin",
					headers: expect.objectContaining({
						"X-Requested-With": "hotaisle-console",
					}),
					method,
				})
			);
		}
	});
	it.each([403, 409, 422, 503])(
		"preserves API failures (%s)",
		async (status) => {
			vi.stubGlobal(
				"fetch",
				vi
					.fn()
					.mockResolvedValue(
						Response.json({ message: "Not allowed" }, { status })
					)
			);
			await expect(api.disableAutoRebill("lab")).rejects.toMatchObject({
				message: "Not allowed",
				status,
			});
		}
	);
});
