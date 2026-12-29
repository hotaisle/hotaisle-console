import type { QueryClient } from "@tanstack/react-query";
import { useQuery } from "@tanstack/react-query";
import { machineKey } from "../../../../shared/machine-identity";
import type { MachineRef } from "../../lib/api";
import { api } from "../../lib/api";

const CACHE_MS = 10 * 60_000;
const prefix = (team: string, vm: MachineRef) => [
	"resource",
	"ssh-host-keys",
	machineKey(team, vm),
];

export function clearSSHHostKeys(
	client: QueryClient,
	team: string,
	vm: MachineRef
) {
	client.removeQueries({ queryKey: prefix(team, vm) });
}

export function useSSHHostKeys(
	team: string,
	vm: MachineRef,
	host: string,
	port: number,
	open: boolean
) {
	return useQuery({
		// Warm once while closed. Opening reuses the request or refreshes stale data.
		enabled: (query) => open || query.state.status === "pending",
		// A legacy name alone cannot identify a rental after leaving its card.
		gcTime: vm.deployment_id ? CACHE_MS : 0,
		queryFn: () => api.sshHostKeys(team, vm, open ? "auto" : "low"),
		queryKey: [...prefix(team, vm), host, port],
		refetchOnWindowFocus: false,
		retry: false,
		staleTime: CACHE_MS,
	});
}
