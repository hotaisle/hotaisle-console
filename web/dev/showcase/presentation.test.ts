import { describe, expect, it } from "vitest";
import {
	captionColor,
	captionLayout,
	captionMotion,
	isBrandCaption,
} from "./presentation";

describe("showcase caption presentation", () => {
	it.each(["sign-in", "approve", "create-team"])(
		"keeps %s captions to the right of the form and its footer",
		(id) => {
			const layout = captionLayout(id);
			expect(layout.x * 1920).toBeGreaterThan(1100);
			expect(layout.y * 1080).toBeGreaterThan(500);
			expect((layout.x + layout.width) * 1920).toBeLessThan(1800);
		}
	);
	it.each(["members", "api-tokens"])(
		"keeps %s captions in the gutter outside the management area",
		(id) => {
			const layout = captionLayout(id);
			const managementRight = (1920 + 1120) / 2;
			expect(layout.x * 1920).toBeGreaterThan(managementRight + 16);
			expect((layout.x + layout.width) * 1920).toBeLessThan(1920 - 24);
		}
	);
	it.each([
		"funds",
		"auto-rebill",
		"image",
		"launch",
		"ready",
		"end",
		"history",
		"theme",
		"defaults",
	])("keeps %s captions below the racks and beside the open drawer", (id) => {
		const layout = captionLayout(id);
		expect(layout.x * 1920).toBeGreaterThan(532);
		expect((layout.x + layout.width) * 1920).toBeLessThan(1020);
		expect(layout.y * 1080).toBeGreaterThan(790);
	});
	it("clears captions at their edges without moving the full scene", () => {
		expect(captionMotion(9, 10, 14).opacity).toBe(0);
		expect(captionMotion(10, 10, 14).opacity).toBe(0);
		expect(captionMotion(11, 10, 14)).toEqual({ offset: 0, opacity: 1 });
		expect(captionMotion(14, 10, 14).opacity).toBe(0);
		expect(captionMotion(15, 10, 14).opacity).toBe(0);
	});
	it("keeps readable caption colors across the actual light-theme click", () => {
		const dark = captionColor(10.32, 10);
		const light = captionColor(10.325, 10);
		expect(dark).toBe("rgb(244 242 236)");
		expect(light).toBe("rgb(25 25 22)");
		expect(captionColor(11, 10)).toBe(light);
		expect(captionColor(100, Number.POSITIVE_INFINITY)).toBe(dark);
	});
	it("lets brand cards carry the opening and closing lines", () => {
		expect(isBrandCaption("welcome")).toBe(true);
		expect(isBrandCaption("finish")).toBe(true);
		expect(isBrandCaption("auto-rebill")).toBe(false);
	});
});
