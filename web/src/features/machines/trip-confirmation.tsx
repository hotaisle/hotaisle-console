import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useRef } from "react";
import { HoldButton } from "../../components/ui/hold-button";
import { KeyboardScope } from "../../components/ui/keyboard-scope";
import { useShortcut } from "../../hooks/use-shortcut";
import { api } from "../../lib/api";
import { hoursOr } from "../../lib/format";
import { PowerActionConfirmation } from "./power-action-confirmation";
import { clearSSHHostKeys } from "./use-ssh-host-keys";

import type { TripContext } from "./use-trip";
export function TripConfirmation({ context }: { context: TripContext }) {
	if (context.panel && typeof context.panel === "object") {
		return (
			<KeyboardScope>
				<PowerActionConfirmation context={context} operation={context.panel} />
			</KeyboardScope>
		);
	}
	return (
		<KeyboardScope>
			<EndOrRebuildConfirmation context={context} />
		</KeyboardScope>
	);
}

function EndOrRebuildConfirmation({ context }: { context: TripContext }) {
	const heading = useRef<HTMLHeadingElement>(null);
	const {
		team,
		vm,
		minimumMin,
		panel,
		setPanel,
		force,
		busy,
		underMin,
		minCost,
		act,
		end,
	} = context;

	const client = useQueryClient();
	const handleRebuild = useCallback(async () => {
		await act(
			"Rebuilding",
			async () => {
				await api.rebuild(team.handle, vm);
				clearSSHHostKeys(client, team.handle, vm);
			},
			`${vm.name} is rebuilding.`
		);
		setPanel(null);
	}, [act, client, setPanel, team, vm]);
	const handleOnClick = useCallback(() => setPanel(null), [setPanel]);
	const rebuildTitle = vm.metal
		? "Reinstall the operating system?"
		: "Rebuild from a fresh image?";
	const title = panel === "end" ? `End ${vm.name}?` : rebuildTitle;
	useLayoutEffect(() => {
		heading.current?.focus({ preventScroll: true });
	}, []);
	useShortcut("Escape", handleOnClick, {
		enabled: !busy,
		meta: { name: panel === "end" ? "Keep it running" : "Cancel rebuild" },
	});
	function resolveValue() {
		const deletion = `This deletes the ${vm.metal ? "server" : "machine"} and everything on its ${vm.metal ? "disks" : "disk"}.`;
		if (minimumMin !== undefined && (force || underMin)) {
			const estimate = minCost
				? `Estimated total: ${minCost}.`
				: "The full minimum reservation applies.";
			return `${deletion} The minimum reservation is ${hoursOr(minimumMin)}. ${estimate}`;
		}
		if (minimumMin === undefined || context.ranMs === undefined || force) {
			return `${deletion} Billing stops, but a minimum reservation may still apply. The API has not provided enough information to estimate the charge.`;
		}
		return `${deletion} After release, billing stops.`;
	}
	return (
		<>
			{" "}
			{!!panel && (
				<dialog
					aria-label={panel === "end" ? "End this machine" : "Rebuild"}
					className="sheet"
					key={typeof panel === "string" ? panel : undefined}
					open
				>
					<h3 className="sheet-t overlay-title" ref={heading} tabIndex={-1}>
						{title}
					</h3>
					{panel === "end" && (
						<>
							<p className="muted small">{resolveValue()}</p>
							<HoldButton
								busy={busy === "End"}
								busyLabel="Ending"
								label={force ? "Hold to end anyway" : "Hold to end"}
								onConfirm={end}
								tone="danger"
							/>
						</>
					)}
					{panel === "rebuild" && (
						<>
							<p className="muted small">
								Everything on its {vm.metal ? "disks" : "disk"} is deleted. You
								keep the {vm.metal ? "server" : "machine"} and its address.
							</p>
							<HoldButton
								busy={busy === "Rebuilding"}
								busyLabel="Rebuilding"
								label="Hold to rebuild"
								onConfirm={handleRebuild}
								tone="danger"
							/>
						</>
					)}
					<button
						className="btn-text sheet-x"
						disabled={!!busy}
						onClick={handleOnClick}
						type="button"
					>
						{panel === "end" ? "Keep it running" : "Cancel"}
					</button>
				</dialog>
			)}
		</>
	);
}
