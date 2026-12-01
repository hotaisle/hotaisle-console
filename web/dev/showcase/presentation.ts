export function isBrandCaption(id: string) {
	return id === "welcome" || id === "finish";
}

// Keep captions clear of the widest view each scene visits.
// Coordinates are fractions of the 16:9 capture viewport.
export function captionLayout(id: string) {
	if (["sign-in", "approve", "create-team"].includes(id)) {
		return { width: 0.3, x: 0.6, y: 0.48 };
	}
	if (id === "members" || id === "api-tokens") {
		return { width: 0.175, x: 0.805, y: 0.44 };
	}
	return { width: 0.245, x: 0.28, y: 0.74 };
}

export const CAPTION_ENTER_SECONDS = 0.32;
export const CAPTION_EXIT_SECONDS = 0.2;
export const THEME_BLEND_SECONDS = 0.65;

export function captionMotion(time: number, start: number, end: number) {
	const progress = Math.max(
		0,
		Math.min(
			1,
			(time - start) / CAPTION_ENTER_SECONDS,
			(end - time) / CAPTION_EXIT_SECONDS
		)
	);
	return { offset: 12 * (1 - progress) ** 2, opacity: progress };
}

export function captionColor(time: number, lightAt: number) {
	// Switch at the midpoint instead of fading text into the background.
	return time < lightAt + THEME_BLEND_SECONDS / 2
		? "rgb(244 242 236)"
		: "rgb(25 25 22)";
}
