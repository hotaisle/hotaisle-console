import { screen, waitForElementToBeRemoved } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithQuery } from "../../../test/render";
import { api } from "../../lib/api";
import { ConsoleLink } from "./console-link";
import { consoleURL } from "./console-url";

afterEach(() => vi.unstubAllEnvs());

describe("bare-metal console link", () => {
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
	])(
		"hides a console entry when the API returns an unsafe URL: %s",
		async (url) => {
			vi.spyOn(api, "bareMetalConsole").mockResolvedValue({ url });
			renderWithQuery(
				<ConsoleLink onOpen={vi.fn()} server="server" team="lab" />
			);
			await waitForElementToBeRemoved(
				screen.getByRole("button", { busy: true })
			);
			expect(screen.queryByRole("link")).not.toBeInTheDocument();
			expect(screen.queryByRole("alert")).not.toBeInTheDocument();
		}
	);
	it("hides unavailable access without displaying a failed preview action", async () => {
		const read = vi
			.spyOn(api, "bareMetalConsole")
			.mockRejectedValue(
				new Error("The preview cannot open a real server console.")
			);
		renderWithQuery(
			<ConsoleLink onOpen={vi.fn()} server="server" team="lab" />
		);
		await waitForElementToBeRemoved(screen.getByRole("button", { busy: true }));
		expect(read).toHaveBeenCalledWith("lab", "server");
		expect(screen.queryByRole("link")).not.toBeInTheDocument();
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
	});
});
