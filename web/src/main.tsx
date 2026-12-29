import { mountApp, showStartupError } from "./app/mount";
import { captureAttribution } from "./lib/attribution";

if (window.location.hostname === "preview.localhost") {
	showStartupError(
		new Error(
			"The local preview is not available in this build. Run bun run preview and open https://preview.localhost:8787/__preview/."
		)
	);
} else {
	captureAttribution();
	mountApp().catch(showStartupError);
}
