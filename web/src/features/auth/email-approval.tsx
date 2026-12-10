import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { FormError } from "../../components/forms/form-error";
import { api } from "../../lib/api";

export function EmailApproval({
	email,
	onApprovalError,
	onConnected,
	requestCode,
}: {
	email: string;
	onApprovalError: (message: string) => void;
	onConnected: () => Promise<void>;
	requestCode: string;
}) {
	const approval = useQuery({
		gcTime: 0,
		queryFn: api.emailWait,
		queryKey: ["auth", "approval", email],
		refetchInterval: (query) =>
			query.state.data?.done || query.state.error ? false : 300,
		retry: false,
	});
	const { error, mutate, isIdle } = useMutation({ mutationFn: onConnected });
	useEffect(() => {
		if (approval.error) {
			onApprovalError(approval.error.message);
		} else if (approval.data?.done && isIdle) {
			mutate();
		}
	}, [approval.data?.done, approval.error, isIdle, mutate, onApprovalError]);
	return (
		<>
			<h1>Check your email</h1>
			<p className="lede">Your sign-in email is on its way to</p>
			<p className="auth-address">{email}</p>
			<p className="lede">
				Open the sign-in email and select <strong>Review sign-in</strong>. Only
				approve in your browser if the code matches the one below. Then return
				to this Console tab to finish signing in. If the email doesn't arrive,
				check your spam folder.
			</p>
			<section
				aria-labelledby="request-code-label"
				className="auth-request-code"
			>
				<p id="request-code-label">Sign-in code</p>
				<strong>{requestCode}</strong>
			</section>
			<p aria-live="polite" className="auth-waiting" role="status">
				{error ? "Sign-in needs your attention" : "Waiting for your approval"}
			</p>
			{error ? <FormError message={error.message} /> : null}
		</>
	);
}
