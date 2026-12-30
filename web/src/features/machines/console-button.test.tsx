import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithQuery } from "../../../test/render";
import { api } from "../../lib/api";
import { ConsoleButton } from "./console-button";
import { consoleURL } from "./console-url";

afterEach(() => vi.unstubAllEnvs());

function clickConsole() {
	const onOpen = vi.fn();
	renderWithQuery(<ConsoleButton onOpen={onOpen} server="server" team="lab" />);
	fireEvent.click(screen.getByRole("button", { name: "Console" }));
	return onOpen;
}

function mockTab() {
	const tab = {
		close: vi.fn(),
		closed: false,
		location: { replace: vi.fn() },
		opener: window,
	};
	vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
	return tab;
}

describe("bare-metal console", () => {
	it("permits the mock console only in an isolated preview build", () => {
		const page = new URL("https://preview.localhost:8787/__preview/");
		const mock = "https://preview.localhost:8787/__preview/console.html";
		vi.stubEnv("MODE", "preview");
		expect(consoleURL(mock, page)).toBe(mock);
		const insecure = "http://preview.localhost:8787/__preview/console.html";
		expect(() => consoleURL(insecure, new URL(insecure))).toThrow();
		expect(() =>
			consoleURL("https://example.invalid/__preview/console.html", page)
		).toThrow();
		expect(() =>
			consoleURL("https://preview.localhost:8787/other", page)
		).toThrow();
		expect(() => consoleURL(mock, new URL("https://localhost:8787"))).toThrow();
		vi.stubEnv("MODE", "production");
		expect(() => consoleURL(mock, page)).toThrow();
	});
	it.each([
		"http://console.example.invalid/session",
		"javascript:alert(1)",
		"https://user:password@console.example.invalid/session",
		"not a URL",
	])("closes the tab without navigating to an unsafe URL: %s", async (url) => {
		const tab = mockTab();
		vi.spyOn(api, "bareMetalConsole").mockResolvedValue({ url });
		const onOpen = clickConsole();
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Could not open the server console."
		);
		expect(tab.close).toHaveBeenCalledOnce();
		expect(tab.location.replace).not.toHaveBeenCalled();
		expect(onOpen).not.toHaveBeenCalled();
	});
	it("shows and copies the same one-time URL when a pop-up is blocked", async () => {
		const user = userEvent.setup();
		const url = "https://console.example.invalid/session?ticket=a%2Bb&view=1";
		vi.spyOn(window, "open").mockReturnValue(null);
		const write = vi
			.spyOn(navigator.clipboard, "writeText")
			.mockResolvedValue();
		const request = vi
			.spyOn(api, "bareMetalConsole")
			.mockResolvedValue({ url });
		const onOpen = clickConsole();
		expect(
			await screen.findByRole("textbox", { name: "One-time console URL" })
		).toHaveValue(url);
		expect(screen.getByRole("status")).toHaveTextContent("Pop-up blocked");
		expect(write).not.toHaveBeenCalled();
		await user.click(screen.getByRole("button", { name: "Copy URL" }));
		expect(await screen.findByRole("button", { name: "Copied" })).toBeVisible();
		expect(write).toHaveBeenCalledExactlyOnceWith(url);
		expect(request).toHaveBeenCalledExactlyOnceWith("lab", "server");
		expect(onOpen).not.toHaveBeenCalled();
	});
	it("never exposes or copies a rejected console URL", async () => {
		const user = userEvent.setup();
		const write = vi.spyOn(navigator.clipboard, "writeText");
		const url = "http://console.example.invalid/session";
		vi.spyOn(api, "bareMetalConsole").mockResolvedValue({ url });
		renderWithQuery(
			<ConsoleButton onOpen={vi.fn()} server="server" team="lab" />
		);
		await user.click(screen.getByRole("button", { name: "Copy URL" }));
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Could not open the server console."
		);
		expect(screen.queryByDisplayValue(url)).not.toBeInTheDocument();
		expect(write).not.toHaveBeenCalled();
	});
	it("closes the tab on failure and waits for a new click to retry", async () => {
		const tab = mockTab();
		const request = vi
			.spyOn(api, "bareMetalConsole")
			.mockRejectedValueOnce(new Error("Console unavailable"))
			.mockResolvedValueOnce({ url: "https://console.example.invalid/retry" });
		const onOpen = clickConsole();
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Could not open the server console."
		);
		expect(tab.close).toHaveBeenCalledOnce();
		expect(tab.location.replace).not.toHaveBeenCalled();
		expect(request).toHaveBeenCalledOnce();
		expect(onOpen).not.toHaveBeenCalled();
		const retry = mockTab();
		fireEvent.click(screen.getByRole("button", { name: "Console" }));
		await waitFor(() => expect(onOpen).toHaveBeenCalledOnce());
		expect(retry.location.replace).toHaveBeenCalledWith(
			"https://console.example.invalid/retry"
		);
		expect(request).toHaveBeenCalledTimes(2);
		await waitFor(() =>
			expect(screen.queryByRole("alert")).not.toBeInTheDocument()
		);
	});
});
