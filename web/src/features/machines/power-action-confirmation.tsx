import { useMutation } from "@tanstack/react-query";
import { useCallback, useId, useLayoutEffect, useRef } from "react";
import { machineAddress } from "../../../../shared/machine-identity";
import { FormError } from "../../components/forms/form-error";
import { HoldButton } from "../../components/ui/hold-button";
import { useShortcut } from "../../hooks/use-shortcut";
import { api } from "../../lib/api";
import type { PowerOperation } from "./power-actions";
import type { TripContext } from "./use-trip";

export function PowerActionConfirmation({
	context,
	operation,
}: {
	context: TripContext;
	operation: PowerOperation;
}) {
	const heading = useRef<HTMLHeadingElement>(null);
	const titleId = useId();
	const close = useCallback(() => context.setPanel(null), [context.setPanel]);
	useLayoutEffect(() => {
		heading.current?.focus({ preventScroll: true });
	}, []);
	const action = useMutation({
		mutationFn: async () => {
			if (operation.action === "ac-reset") {
				const power = await api.bareMetalPowerState(
					context.team.handle,
					machineAddress(context.vm)
				);
				if (power.state.toLowerCase() !== "off") {
					throw new Error("Power off the server before an AC reset.");
				}
			}
			await api.power(context.team.handle, context.vm, operation.action);
		},
		onSuccess: () => {
			context.toast(
				`${operation.label} requested. Checking the server's status.`
			);
			context.onChanged();
			close();
		},
	});
	useShortcut("Escape", close, {
		enabled: !action.isPending,
		meta: { name: "Cancel operation" },
	});
	const confirm = useCallback(() => action.mutate(), [action.mutate]);
	const dismissError = useCallback(() => {
		action.reset();
		heading.current?.focus({ preventScroll: true });
	}, [action.reset]);
	return (
		<section aria-labelledby={titleId} className="sheet">
			<h3
				className="sheet-t overlay-title"
				id={titleId}
				ref={heading}
				tabIndex={-1}
			>
				{operation.label}?
			</h3>
			<p className="muted small">{operation.warning}</p>
			<FormError message={action.error?.message} onDismiss={dismissError} />
			<HoldButton
				busy={action.isPending}
				busyLabel="Sending"
				label={`Hold to ${operation.label.toLowerCase()}`}
				onConfirm={confirm}
				tone="danger"
			/>
			<button
				className="btn-text sheet-x"
				disabled={action.isPending}
				onClick={close}
				type="button"
			>
				Cancel
			</button>
		</section>
	);
}
