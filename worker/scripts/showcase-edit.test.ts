import { describe, expect, it } from "vitest";
import {
	BROWSER_REVEAL_SECONDS,
	editTiming,
	INTRO_SECONDS,
	walkthroughFrames,
} from "./showcase-edit";

describe("showcase edit timing", () => {
	it("adds the credits pause after the actual navigation click", () => {
		const edit = editTiming({
			cues: [
				{
					end: 18.24,
					events: [15.42],
					id: "funds",
					start: 14.46,
					text: "Credits",
				},
				{ end: 68.64, id: "finish", start: 63.84, text: "Finish" },
			],
			startedAt: 1000,
		});
		expect(edit.holdAt).toBeGreaterThan(15.42);
		expect(edit.frameTime(15.42)).toBeCloseTo(15.42 + INTRO_SECONDS);
		expect(edit.frameTime(15.8)).toBeCloseTo(15.8 + INTRO_SECONDS + 1.92);
	});
	it("excludes pre-playback setup frames from the intro and playback", () => {
		const frames = walkthroughFrames(
			[
				{ file: "setup-light.jpg", time: 99.9 },
				{ file: "playback-dark.jpg", time: 100.2 },
				{ file: "playing.jpg", time: 110 },
				{ file: "finished.jpg", time: 160 },
			],
			{
				cues: [{ end: 60, id: "finish", start: 55, text: "Finish" }],
				startedAt: 100_000,
			}
		);
		expect(frames).toEqual([
			{ file: "playback-dark.jpg", time: 100 },
			{ file: "playback-dark.jpg", time: 100.2 },
			{ file: "playing.jpg", time: 110 },
		]);
	});
	it("holds credits without shifting their narration and keeps later speech aligned", () => {
		const edit = editTiming({
			cues: [
				{ end: 21.18, id: "funds", start: 17.34, text: "Credits" },
				{ end: 55.26, id: "image", start: 21.18, text: "Image" },
				{ end: 60, id: "finish", start: 55.26, text: "Finish" },
			],
			startedAt: 1000,
		});
		const [welcome, tour, credits, image, finish] = edit.cues;
		expect(welcome.start).toBeCloseTo(1.44);
		expect(welcome.end).toBe(tour.start);
		expect(tour.text).toBe("Let's take a tour of the console.");
		expect(tour.end).toBeLessThan(BROWSER_REVEAL_SECONDS);
		expect(BROWSER_REVEAL_SECONDS).toBeLessThan(edit.frameTime(0));
		expect(credits.start).toBeCloseTo(25.5);
		expect(credits.end).toBeCloseTo(31.26);
		expect(edit.frameTime(21.18)).toBeCloseTo(image.start);
		expect(finish.start).toBeCloseTo(65.34);
		expect(finish.end).toBeCloseTo(70.08);
	});
	it("rejects missing scene anchors instead of producing a mistimed edit", () => {
		expect(() => editTiming({ cues: [], startedAt: 1000 })).toThrow(
			"needs credits and closing scenes"
		);
	});
	it("retimes footage, narration, and reading pauses to a replacement track", () => {
		const source = {
			cues: [
				{ end: 21.18, id: "funds", start: 17.34, text: "Credits" },
				{ end: 60, id: "finish", start: 55.26, text: "Finish" },
			],
			startedAt: 1000,
		};
		const scale = 125 / 118;
		const edit = editTiming(source, scale);
		const [welcome, tour, credits, finish] = edit.cues;
		expect(welcome.start).toBeCloseTo(1.44 * scale);
		expect(tour.end).toBeLessThan(BROWSER_REVEAL_SECONDS * scale);
		expect(credits.start).toBeCloseTo(25.5 * scale);
		expect(edit.frameTime(55.26)).toBeCloseTo(finish.start);
		expect(finish.end).toBeCloseTo(70.08 * scale);
		for (const invalid of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 10]) {
			expect(() => editTiming(source, invalid)).toThrow("tempo scale");
		}
	});
});
