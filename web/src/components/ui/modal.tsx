import type { ReactNode } from "react";
import { useCallback, useEffect, useId, useRef } from "react";
import { ErrorNotices } from "./error-notices";
import { KeyboardScope } from "./keyboard-scope";

export function Modal({
	title,
	onClose,
	children,
	busy = false,
	descriptionId,
	showClose = true,
}: {
	title: string;
	onClose: () => void;
	children: ReactNode;
	busy?: boolean;
	descriptionId?: string;
	showClose?: boolean;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	const heading = useRef<HTMLHeadingElement>(null);
	const titleId = useId();
	const cancel = useCallback(
		(event: React.SyntheticEvent<HTMLDialogElement>) => {
			if (busy) {
				event.preventDefault();
			}
		},
		[busy]
	);
	const closed = useCallback(
		(event: React.SyntheticEvent<HTMLDialogElement>) => {
			if (!event.currentTarget.open) {
				onClose();
			}
		},
		[onClose]
	);
	useEffect(() => {
		const dialog = ref.current;
		const titleElement = heading.current;
		if (!(dialog && titleElement)) {
			return;
		}
		titleElement.autofocus = true;
		dialog.showModal();
		return () => dialog.close();
	}, []);
	return (
		<KeyboardScope>
			<dialog
				aria-describedby={descriptionId}
				aria-labelledby={titleId}
				className="scrim"
				{...{ closedby: busy ? "none" : "closerequest" }}
				onCancel={cancel}
				onClose={closed}
				ref={ref}
			>
				<ErrorNotices>
					<div className="modal">
						<div className="modal-h">
							<h2
								className="overlay-title"
								id={titleId}
								ref={heading}
								tabIndex={-1}
							>
								{title}
							</h2>
							{showClose ? (
								<form method="dialog">
									<button
										aria-label="Close"
										className="btn ghost"
										disabled={busy}
										type="submit"
									>
										Close
									</button>
								</form>
							) : null}
						</div>
						{children}
					</div>
				</ErrorNotices>
			</dialog>
		</KeyboardScope>
	);
}
