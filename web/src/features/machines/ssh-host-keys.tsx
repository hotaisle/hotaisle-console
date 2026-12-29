import type { SyntheticEvent } from "react";
import { useCallback, useState } from "react";
import { FormError } from "../../components/forms/form-error";
import { CopyButton } from "../../components/ui/copy-button";
import type { MachineRef } from "../../lib/api";
import { APIError } from "../../lib/api";
import { useSSHHostKeys } from "./use-ssh-host-keys";

interface HostKeyProps {
	host: string;
	port: number;
	team: string;
	vm: MachineRef;
}

function lookupError(error: Error) {
	if (error instanceof APIError) {
		switch (error.status) {
			case 409:
				return "This machine isn’t ready for SSH. Reopen SSH host keys once it’s running.";
			case 502:
				return "Couldn’t reach the SSH service. Check that SSH is running, then reopen SSH host keys.";
			case 504:
				return "The SSH host key check timed out. Reopen SSH host keys to try again.";
			default:
				break;
		}
	}
	return "Couldn’t confirm this machine’s SSH host keys. Reopen SSH host keys to try again.";
}

function Observation({
	team,
	vm,
	host,
	port,
	open,
}: HostKeyProps & { open: boolean }) {
	const keys = useSSHHostKeys(team, vm, host, port, open);
	if (!open) {
		return null;
	}
	if (keys.isPending || keys.isFetching) {
		return <output>Checking SSH host keys…</output>;
	}
	if (keys.isError) {
		return <FormError message={lookupError(keys.error)} />;
	}
	const { host_keys, observed_at } = keys.data;
	const address = port === 22 ? host : `[${host}]:${port}`;
	const entries = host_keys
		.map((key) => `${address} ${key.type} ${key.public_key}`)
		.join("\n");
	return (
		<div className="host-key-observation">
			<p>
				Compare the fingerprint in your SSH prompt with the matching key below.
				If it differs, don’t connect.
			</p>
			<figure>
				<dl>
					{host_keys.map((key) => (
						<div key={key.fingerprint}>
							<dt>{key.type}</dt>
							<dd>
								<code>{key.fingerprint}</code>
							</dd>
						</div>
					))}
				</dl>
				<figcaption className="muted">
					Observed{" "}
					<time dateTime={observed_at}>
						{new Date(observed_at).toLocaleString()}
					</time>
				</figcaption>
			</figure>
			<details>
				<summary>Public keys for known_hosts</summary>
				<div className="known-hosts">
					<code>
						{host_keys.map((key, index) => (
							<span key={key.fingerprint}>
								{index > 0 ? "\n" : ""}
								<span className="known-host-address">{address}</span>{" "}
								<strong>{key.type}</strong> {key.public_key}
							</span>
						))}
					</code>
					<CopyButton label="Copy entries" text={entries} />
				</div>
			</details>
		</div>
	);
}

export function SSHHostKeys(props: HostKeyProps) {
	const [open, setOpen] = useState(false);
	const toggle = useCallback((event: SyntheticEvent<HTMLDetailsElement>) => {
		setOpen(event.currentTarget.open);
	}, []);
	return (
		<details className="ssh-host-keys" onToggle={toggle}>
			<summary>SSH host keys</summary>
			<Observation {...props} open={open} />
		</details>
	);
}
