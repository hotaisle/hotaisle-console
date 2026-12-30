import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { sound } from "../../lib/sound";
import { FormError } from "../forms/form-error";
import { ButtonLabels } from "./button-labels";

export function useCopy() {
	const copy = useMutation({
		gcTime: 0,
		mutationFn: (text: string) => navigator.clipboard.writeText(text),
		networkMode: "always",
		onSuccess: () => sound.tick(),
	});
	useEffect(() => {
		if (!copy.isSuccess) {
			return;
		}
		const timer = window.setTimeout(copy.reset, 2000);
		return () => window.clearTimeout(timer);
	}, [copy.isSuccess, copy.reset]);
	return copy;
}

export function CopyButton({
	text,
	label = "Copy",
	className = "",
	showText = false,
}: {
	text: string;
	label?: string;
	className?: string;
	showText?: boolean;
}) {
	const copy = useCopy();
	const click = useCallback(() => copy.mutate(text), [copy.mutate, text]);
	return (
		<span className={showText ? "cmd" : undefined}>
			{!!showText && (
				<button
					aria-label={`Copy ${text}`}
					className="copy-command-value"
					onClick={click}
					type="button"
				>
					<code>{text}</code>
				</button>
			)}
			<button
				className={`btn copy ${copy.isSuccess ? "done" : ""} ${className}`}
				onClick={click}
				type="button"
			>
				<ButtonLabels active={copy.isSuccess} alternate="Copied">
					{label}
				</ButtonLabels>
			</button>
			{!!copy.isError && (
				<FormError message="Copy failed. Select the text and copy it manually." />
			)}
		</span>
	);
}
