import { useMutation } from "@tanstack/react-query";
import { useCallback, useId } from "react";
import { FormError } from "../../components/forms/form-error";
import { ButtonLabels } from "../../components/ui/button-labels";
import { useCopy } from "../../components/ui/copy-button";
import { currentSessionEpoch } from "../../hooks/use-session";
import { api } from "../../lib/api";
import { reserveTab } from "../../lib/reserve-tab";
import { consoleURL } from "./console-url";

export function ConsoleButton({
	team,
	server,
	onOpen,
}: {
	team: string;
	server: string;
	onOpen: () => void;
}) {
	const descriptionId = useId();
	const copy = useCopy();
	const session = useMutation({
		gcTime: 0,
		mutationFn: async (target: Window | null | "copy") => {
			const tab = target === "copy" ? null : target;
			const epoch = currentSessionEpoch();
			try {
				const { url } = await api.bareMetalConsole(team, server);
				if (epoch !== currentSessionEpoch()) {
					tab?.close();
					return;
				}
				const href = consoleURL(url);
				if (!tab) {
					return href;
				}
				if (!tab.closed) {
					tab.location.replace(href);
				}
				return null;
			} catch (cause) {
				tab?.close();
				throw new Error("Could not open the server console. Try again.", {
					cause,
				});
			}
		},
		networkMode: "always",
		retry: false,
	});
	const open = useCallback(() => {
		copy.reset();
		session.mutate(reserveTab(), {
			onSuccess: (link) => {
				if (link === null) {
					onOpen();
				}
			},
		});
	}, [copy.reset, session.mutate, onOpen]);
	const copyURL = useCallback(() => {
		if (session.data) {
			copy.mutate(session.data);
			return;
		}
		// Per-click callbacks are detached if the menu closes during the request.
		session.mutate("copy", {
			onSuccess: (link) => {
				if (link) {
					copy.mutate(link);
				}
			},
		});
	}, [copy.mutate, session.mutate, session.data]);
	const busy = session.isPending || copy.isPending;
	const copying = session.variables === "copy";
	return (
		<div className="console-operation">
			<button
				aria-busy={session.isPending && !copying}
				aria-describedby={descriptionId}
				aria-label="Console"
				className="operation"
				disabled={busy}
				onClick={open}
				type="button"
			>
				<strong>Console ↗</strong>
				<span id={descriptionId}>Open in a new tab.</span>
			</button>
			<button
				aria-busy={(session.isPending && copying) || copy.isPending}
				aria-live="polite"
				className={`btn copy ${copy.isSuccess ? "done" : ""}`}
				disabled={busy}
				onClick={copyURL}
				type="button"
			>
				<ButtonLabels active={copy.isSuccess} alternate="Copied">
					Copy URL
				</ButtonLabels>
			</button>
			{session.data ? (
				<div className="console-url">
					<span role="status">
						{!copying && "Pop-up blocked. "}
						Paste this one-time URL into a new tab.
					</span>
					<textarea
						aria-label="One-time console URL"
						readOnly
						rows={3}
						spellCheck={false}
						value={session.data}
					/>
				</div>
			) : null}
			{session.error ? (
				<FormError message={session.error.message} onDismiss={session.reset} />
			) : null}
			{copy.isError ? (
				<FormError
					message="Copy failed. Select the console URL and copy it manually."
					onDismiss={copy.reset}
				/>
			) : null}
		</div>
	);
}
