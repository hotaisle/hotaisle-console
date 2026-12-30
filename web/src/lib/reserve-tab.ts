/** Reserve a tab during the user's click, before the API request consumes activation. */
export function reserveTab() {
	const tab = window.open("about:blank", "_blank");
	if (tab) {
		tab.opener = null;
	}
	return tab;
}
