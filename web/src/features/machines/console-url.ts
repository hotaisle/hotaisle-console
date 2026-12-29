export function consoleURL(
	value: string,
	page = new URL(window.location.href)
) {
	const url = new URL(value);
	const allowedDestination =
		import.meta.env.MODE === "preview"
			? url.hostname === "preview.localhost" &&
				url.origin === page.origin &&
				url.pathname === "/__preview/console.html"
			: url.hostname !== "preview.localhost";
	if (
		url.protocol !== "https:" ||
		url.username ||
		url.password ||
		!allowedDestination
	) {
		throw new Error("The API returned an invalid console link.");
	}
	return url.href;
}
