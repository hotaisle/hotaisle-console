import { useCallback } from "react";
import { usePrefs } from "../../lib/prefs";

export function useFanMotion() {
	// Cooling fans run independently of scene transitions; their button pauses them.
	const [{ fanMotion: moving }, set] = usePrefs();
	const toggle = useCallback(() => set({ fanMotion: !moving }), [moving, set]);
	return { moving, toggle };
}
