import { describe, expect, it } from "vitest";
import { safeReturnTo, validateSearch } from "./route-state";

describe("protected links", () => {
	it("only preserves a supported machine size from rental links", () => {
		expect(safeReturnTo("/?gpus=8")).toBe("/?gpus=8");
		expect(safeReturnTo("/teams?gpus=2")).toBe("/teams?gpus=2");
		for (const url of [
			"/?gpus=16",
			"/?gpus=2&gpus=4",
			"/teams?gpus=4&cloudInit=example",
			"/?gpus=2&offer=example",
			"/?gpus=4#ref=example",
			"//outside.invalid/?gpus=1",
		]) {
			expect(safeReturnTo(url)).toBeUndefined();
		}
	});
	it("drops legacy plaintext cloud-init parameters from protected links", () => {
		expect(
			safeReturnTo(
				"/teams/lab/launch?gpus=2&cloudInit=https%3A%2F%2Fexample.invalid%2Ftemplate%3Ftoken%3Ddummy"
			)
		).toBe("/teams/lab/launch?gpus=2");
		expect(
			validateSearch({ cloudInit: "https://example.invalid/private", gpus: 2 })
		).toEqual({
			gpus: 2,
			image: undefined,
			page: undefined,
			pageSize: undefined,
			returnTo: undefined,
		});
	});
});
