import { FormError } from "../../components/forms/form-error";
import { CopyButton } from "../../components/ui/copy-button";
import { sshCommand } from "../../lib/format";
import { SSHHostKeys } from "./ssh-host-keys";
import type { TripContext } from "./use-trip";

export function TripConnection({ context }: { context: TripContext }) {
	const { host, ssh, ready, team, vm } = context;
	if (!(ready && ssh)) {
		return null;
	}
	const command = sshCommand(ssh);
	if (!command) {
		return (
			<FormError
				message={
					"Connection details are unavailable. Refresh this machine and try again."
				}
			/>
		);
	}
	return (
		<div className="connection">
			<div className="ssh">
				<code>
					{command.slice(0, -host.length)}
					<wbr />
					{host}
				</code>
				<CopyButton className="ghost" text={command} />
			</div>
			<SSHHostKeys host={host} port={ssh.port} team={team.handle} vm={vm} />
		</div>
	);
}
