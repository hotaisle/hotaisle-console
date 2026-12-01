import type { Cue } from "../../web/dev/showcase/runner";

export const BRAND_HOLD_SECONDS = 0.96;
export const BROWSER_REVEAL_SECONDS = 7.32;
export const INTRO_SECONDS = 8.16;
export const INTRO_CUES: Cue[] = [
	{
		end: 4.8,
		id: "welcome",
		start: 1.44,
		text: "Hello and welcome to Hot Aisle Console.",
	},
	{
		end: 7.2,
		id: "tour",
		start: 4.8,
		text: "Let's take a tour of the console.",
	},
];
export const CREDITS_HOLD_SECONDS = 1.92;
export const CONSOLE_URL = "https://console.hotaisle.app";

export interface Frame {
	file: string;
	time: number;
}
export interface Timing {
	cues: Cue[];
	startedAt: number;
}

// Setup frames may use another theme or contain studio controls. Never reuse one
// as the opening still: hold the first actual playback frame back to time zero.
export function walkthroughFrames(frames: Frame[], timing: Timing): Frame[] {
	const start = timing.startedAt / 1000;
	const end = start + (timing.cues.at(-1)?.end ?? 0);
	const selected = frames.filter(
		(frame) => frame.time >= start && frame.time < end
	);
	const [first] = selected;
	return first && first.time > start
		? [{ ...first, time: start }, ...selected]
		: selected;
}

// Post-production pauses shift footage and speech together. Music stays continuous.
export function editTiming(source: Timing, tempoScale = 1) {
	if (!Number.isFinite(tempoScale) || tempoScale < 0.75 || tempoScale > 1.5) {
		throw new Error("The showcase tempo scale must be between 0.75 and 1.5.");
	}
	const funds = source.cues.find((cue) => cue.id === "funds");
	const finish = source.cues.at(-1);
	if (!funds || finish?.id !== "finish") {
		throw new Error("The showcase needs credits and closing scenes.");
	}
	// Hold only after the recorded navigation has reached the credits screen.
	// Cursor travel can move the click beyond the old fixed scene offset.
	const creditClick = funds.events?.[0];
	const holdAt =
		creditClick === undefined
			? funds.start + 0.96
			: Math.min(funds.end - 0.1, creditClick + 0.24);
	const frameTime = (seconds: number) =>
		(seconds + INTRO_SECONDS + (seconds >= holdAt ? CREDITS_HOLD_SECONDS : 0)) *
		tempoScale;
	const cues = source.cues.map((cue) => ({
		...cue,
		end: frameTime(cue.end),
		start: frameTime(cue.start),
	}));
	return {
		cues: [
			...INTRO_CUES.map((cue) => ({
				...cue,
				end: cue.end * tempoScale,
				start: cue.start * tempoScale,
			})),
			...cues,
		],
		frameTime,
		holdAt,
	};
}
