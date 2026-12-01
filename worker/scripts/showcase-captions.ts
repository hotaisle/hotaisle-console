import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Clip } from "../../web/dev/showcase/narration";
import {
	CAPTION_ENTER_SECONDS,
	CAPTION_EXIT_SECONDS,
	captionColor,
	captionLayout,
	captionMotion,
	isBrandCaption,
	THEME_BLEND_SECONDS,
} from "../../web/dev/showcase/presentation";
import type { Cue } from "../../web/dev/showcase/runner";
import type { CanvasContext, CanvasTools } from "./showcase-canvas";
import { INTRO_CUES } from "./showcase-edit";
import { loadShowcaseTool } from "./showcase-tools";

function drawLines(
	context: CanvasContext,
	text: string,
	x: number,
	y: number,
	lineHeight: number,
	maxWidth: number
) {
	let line = "";
	let baseline = y + lineHeight * 0.8;
	for (const word of text.split(" ")) {
		const next = line ? `${line} ${word}` : word;
		if (line && context.measureText(next).width > maxWidth) {
			context.fillText(line, x, baseline);
			baseline += lineHeight;
			line = word;
		} else {
			line = next;
		}
	}
	context.fillText(line, x, baseline);
}

function captionStyle(id: string, width: number, color: string) {
	const scale = width / 1920;
	if (INTRO_CUES.some((cue) => cue.id === id)) {
		return {
			layout: { width: 0.86, x: 0.5, y: 0.44 },
			align: "center" as const,
			font: `700 ${72 * scale}px Arial`,
			lineHeight: 88 * scale,
			color,
		};
	}
	if (isBrandCaption(id)) {
		return {
			layout: { width: 0.8, x: 0.5, y: 0.84 },
			align: "center" as const,
			font: `${32 * scale}px Arial`,
			lineHeight: 40 * scale,
			color: "rgb(185 184 176)",
		};
	}
	return {
		layout: captionLayout(id),
		align: "left" as const,
		font: `600 ${width * 0.02}px Arial`,
		lineHeight: width * 0.024,
		color,
	};
}

export function spokenCaptions(cues: Cue[], clips: Record<string, Clip>) {
	return cues.map((cue, index) => ({
		...cue,
		end: Math.min(
			cue.end,
			cues[index + 1]?.start ?? cue.end,
			cue.start + clips[cue.id].duration + 0.25
		),
	}));
}

// Raw CDP footage hides studio captions. Render a transparent full-frame track,
// keeping the exact spoken words while letting the application fill the screen.
export async function captionTrack(
	cues: Cue[],
	width: number,
	directory: string,
	duration = cues.at(-1)?.end ?? 0,
	options: { height?: number; lightAt?: number } = {}
) {
	const { createCanvas } =
		await loadShowcaseTool<CanvasTools>("@napi-rs/canvas");
	const scale = width / 1920;
	const height = options.height ?? Math.round((width * 9) / 16);
	const lightAt = options.lightAt ?? Number.POSITIVE_INFINITY;
	const render = (cue: Cue | undefined, time: number, name: string) => {
		const canvas = createCanvas(width, height);
		const context = canvas.getContext("2d");
		if (cue) {
			const motion = captionMotion(time, cue.start, cue.end);
			const { layout, align, font, lineHeight, color } = captionStyle(
				cue.id,
				width,
				captionColor(time, lightAt)
			);
			const x = width * layout.x;
			const y = height * layout.y + motion.offset * scale;
			context.globalAlpha = motion.opacity;
			context.textBaseline = "alphabetic";
			context.textAlign = align;
			context.font = font;
			context.fillStyle = color;
			drawLines(context, cue.text, x, y, lineHeight, width * layout.width);
		}
		const path = join(directory, `${name}.png`);
		writeFileSync(path, canvas.toBuffer("image/png"));
		return path;
	};
	const initial = render(undefined, 0, "caption-blank");
	const entries = [{ path: initial, time: 0 }];
	const themeSwitchAt = lightAt + THEME_BLEND_SECONDS / 2;
	for (const [index, cue] of cues.entries()) {
		const times = new Set([cue.start, cue.start + CAPTION_ENTER_SECONDS]);
		if (themeSwitchAt > cue.start && themeSwitchAt < cue.end) {
			times.add(themeSwitchAt);
		}
		for (let frame = 0; frame <= 10; frame += 1) {
			times.add(cue.start + (frame / 10) * CAPTION_ENTER_SECONDS);
			times.add(cue.end - (frame / 10) * CAPTION_EXIT_SECONDS);
		}
		for (const [frame, time] of [...times].sort((a, b) => a - b).entries()) {
			if (time < cue.start || time > cue.end) {
				continue;
			}
			entries.push({
				path: render(cue, time, `caption-${index}-${frame}`),
				time,
			});
		}
		entries.push({ path: initial, time: cue.end });
	}
	entries.sort((a, b) => a.time - b.time);
	const path = join(directory, "captions.txt");
	const quote = (value: string) => value.replaceAll("'", "'\\''");
	writeFileSync(
		path,
		`${entries
			.map((entry, index) => ({
				...entry,
				duration: (entries[index + 1]?.time ?? duration) - entry.time,
			}))
			.filter((entry) => entry.duration > 0)
			.map(
				(entry) =>
					`file '${quote(entry.path)}'\noption framerate 1000\nduration ${entry.duration}\n`
			)
			.join("")}file '${quote(initial)}'\noption framerate 1000\n`
	);
	return path;
}
