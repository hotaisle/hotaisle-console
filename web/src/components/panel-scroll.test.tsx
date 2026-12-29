import { render, screen } from "@testing-library/react";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PanelScroll } from "./panel-scroll";

afterEach(() => vi.unstubAllGlobals());
describe("panel scroll hints", () => {
	it("accounts for a classic scrollbar and resets the inset for overlay scrollbars", () => {
		let resize = () => undefined;
		const disconnect = vi.fn();
		vi.stubGlobal(
			"ResizeObserver",
			class {
				disconnect = disconnect;
				observe = vi.fn();
				constructor(callback: () => undefined) {
					resize = callback;
				}
			}
		);
		const { container, unmount } = render(<PanelScroll>Content</PanelScroll>);
		const body = container.querySelector<HTMLElement>(".pv-body");
		if (!body) {
			throw new Error("Missing panel scroll body");
		}
		Object.defineProperties(body, {
			clientWidth: { configurable: true, value: 437 },
			offsetWidth: { value: 448 },
		});
		act(resize);
		expect(body.style.getPropertyValue("--panel-scrollbar-size")).toBe("11px");
		Object.defineProperty(body, "clientWidth", { value: 448 });
		act(resize);
		expect(body.style.getPropertyValue("--panel-scrollbar-size")).toBe("0px");
		unmount();
		expect(disconnect).toHaveBeenCalledOnce();
	});
	it("shows hints only while more content lies beyond the corresponding edge", () => {
		let notify: IntersectionObserverCallback = () => undefined;
		const observe = vi.fn();
		const disconnect = vi.fn();
		const Observer = vi.fn(function (
			this: Pick<IntersectionObserver, "disconnect" | "observe">,
			callback: IntersectionObserverCallback
		) {
			notify = callback;
			this.disconnect = disconnect;
			this.observe = observe;
		});
		vi.stubGlobal("IntersectionObserver", Observer);
		const { unmount } = render(<PanelScroll>All machine details</PanelScroll>);
		const more = screen.getByText("Scroll for more ↓");
		const above = screen.getByText("↑ More above");
		const [top, bottom] = observe.mock.calls.map((call) => call[0] as Element);
		const entry = (target: Element, isIntersecting: boolean) =>
			({ isIntersecting, target }) as IntersectionObserverEntry;
		function scroll(atTop: boolean, atBottom: boolean) {
			act(() =>
				notify(
					[entry(top, atTop), entry(bottom, atBottom)],
					{} as IntersectionObserver
				)
			);
		}
		scroll(true, false);
		expect(more).toBeVisible();
		expect(above).not.toBeVisible();
		scroll(false, true);
		expect(more).not.toBeVisible();
		expect(above).toBeVisible();
		scroll(false, false);
		expect(more).toBeVisible();
		expect(above).toBeVisible();
		scroll(true, true);
		expect(more).not.toBeVisible();
		expect(above).not.toBeVisible();
		unmount();
		expect(disconnect).toHaveBeenCalledOnce();
	});
});
