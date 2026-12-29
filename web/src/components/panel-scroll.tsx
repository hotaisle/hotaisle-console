import type { ReactNode } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "./panel-scroll.css";

export function PanelScroll({ children }: { children: ReactNode }) {
	const body = useRef<HTMLDivElement>(null);
	const top = useRef<HTMLSpanElement>(null);
	const bottom = useRef<HTMLSpanElement>(null);
	const [above, setAbove] = useState(false);
	const [below, setBelow] = useState(false);
	useLayoutEffect(() => {
		const element = body.current;
		if (!element) {
			return;
		}
		const measure = () => {
			element.style.setProperty(
				"--panel-scrollbar-size",
				`${element.offsetWidth - element.clientWidth}px`
			);
		};
		measure();
		if (typeof ResizeObserver === "undefined") {
			return;
		}
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	useEffect(() => {
		if (
			typeof IntersectionObserver === "undefined" ||
			!body.current ||
			!top.current ||
			!bottom.current
		) {
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					if (entry.target === top.current) {
						setAbove(!entry.isIntersecting);
					} else {
						setBelow(!entry.isIntersecting);
					}
				}
			},
			// Ignore fractional edge rounding and the panel's trailing padding.
			{ root: body.current, rootMargin: "1px 0px 32px" }
		);
		observer.observe(top.current);
		observer.observe(bottom.current);
		return () => observer.disconnect();
	}, []);
	return (
		<div className="panel-scroll">
			<div className="pv-body" ref={body}>
				<span aria-hidden="true" className="scroll-marker" ref={top} />
				<div
					aria-hidden="true"
					className="scroll-hint scroll-hint-top"
					hidden={!above}
				>
					<span>↑ More above</span>
				</div>
				<div className="panel-content">{children}</div>
				<div
					aria-hidden="true"
					className="scroll-hint scroll-hint-bottom"
					hidden={!below}
				>
					<span>Scroll for more ↓</span>
				</div>
				<span aria-hidden="true" className="scroll-marker" ref={bottom} />
			</div>
		</div>
	);
}
