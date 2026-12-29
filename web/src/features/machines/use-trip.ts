import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { machineKey } from "../../../../shared/machine-identity";
import { isPresent } from "../../../../shared/present";
import { useToast } from "../../components/ui/toast";
import type {
	APIError,
	Ended,
	MachineRecord,
	Team,
	VM,
	VMState,
} from "../../lib/api";
import { api } from "../../lib/api";
import { money, sshHost } from "../../lib/format";
import { vtName } from "../../lib/motion";
import { sound } from "../../lib/sound";
import type { PowerOperation } from "./power-actions";
import { reservationReadings } from "./reservation";
import type { Phase } from "./state";
import { HEAD, phaseOf, stageModeOf, usesCloudInit } from "./state";
import { useNow } from "./use-now";
import { clearSSHHostKeys } from "./use-ssh-host-keys";

export interface TripProps {
	expanded: boolean;
	fallbackRate?: number;
	host?: string;
	morph: boolean;
	onChanged: () => void;
	onEnded: (e: Ended) => void;
	onFocus: () => void;
	record?: MachineRecord;
	state?: VMState;
	team: Team;
	vm: VM;
}

const MINIMUM_RESERVATION_PATTERN = /minimum|reservation/iu;
export function useTrip(props: TripProps) {
	const {
		team,
		vm,
		state,
		record,
		host: server,
		expanded,
		morph,
		onFocus,
		onChanged,
		onEnded,
	} = props;
	const toast = useToast();
	const client = useQueryClient();
	const [ending, setEnding] = useState(false);
	const [panel, setPanel] = useState<null | "end" | "rebuild" | PowerOperation>(
		null
	);
	const [force, setForce] = useState(false);
	const [busy, setBusy] = useState("");
	const supportAccess = useMutation({
		mutationFn: (enabled: boolean) =>
			api.setSupportAccess(team.handle, vm, enabled),
		onSuccess: (_, enabled) => {
			toast(`Support access ${enabled ? "enabled" : "disabled"}.`);
			onChanged();
		},
	});
	const phase = phaseOf(vm, state, ending);
	const prev = useRef<Phase>(phase);
	useEffect(() => {
		if (phase === "building" || phase === "releasing") {
			clearSSHHostKeys(client, team.handle, vm);
		}
	}, [client, phase, team.handle, vm]);
	const now = useNow(1000);
	const { launched, ranMs, price, minimumMin, cost, underMin } =
		reservationReadings(vm, now, props.fallbackRate);
	const g = vm.gpus?.[0];
	const gpus = g ? `${g.count}× ${g.model ?? "GPU"}` : "";
	const minCost =
		isPresent(price) && isPresent(minimumMin)
			? money((price * minimumMin) / 60)
			: "";

	useEffect(() => {
		if (
			prev.current !== "running" &&
			phase === "running" &&
			prev.current !== "unknown"
		) {
			sound.chime();
		}
		prev.current = phase;
	}, [phase]);
	useEffect(() => {
		if (!expanded) {
			setPanel(null);
		}
	}, [expanded]);

	const act = async (label: string, fn: () => Promise<void>, ok: string) => {
		setBusy(label);
		try {
			await fn();
			toast(ok);
			onChanged();
		} catch (e) {
			toast(`${label} didn't work. ${(e as Error).message}`, "err");
		} finally {
			setBusy("");
		}
	};

	const end = async () => {
		// A locally estimated minimum must not authorize a forced release.
		const forced =
			force ||
			(underMin && isPresent(vm.reservation?.minimum_reservation_minutes));
		setBusy("End");
		try {
			await api.release(team.handle, vm, forced);
			setEnding(true);
			const ended = reservationReadings(vm, Date.now(), props.fallbackRate);
			window.setTimeout(
				() =>
					onEnded({
						cents: ended.cost,
						cpu_cores: vm.cpu_cores,
						deployment_id: vm.deployment_id,
						disk_capacity: vm.disk_capacity,
						ended_at: new Date().toISOString(),
						ended_by: "you",
						gpus,
						image: record?.image,
						metal: vm.metal,
						minimum_applied: ended.underMin,
						name: vm.name,
						price_cents: price,
						ram_capacity: vm.ram_capacity,
						ran_ms: ended.ranMs,
						server: vm.metal ? vm.name : server,
						started_at: vm.reservation?.started_at ?? undefined,
						team: team.handle,
					}),
				250
			);
		} catch (e) {
			const err = e as APIError;
			if (
				!forced &&
				err.status >= 400 &&
				err.status < 500 &&
				MINIMUM_RESERVATION_PATTERN.test(err.message)
			) {
				setForce(true);
			} else {
				toast(`Couldn't end it. ${err.message}`, "err");
			}
		} finally {
			setBusy("");
		}
	};

	const copy = async (text: string, what: string) => {
		try {
			await navigator.clipboard.writeText(text);
			sound.tick();
			toast(`Copied ${what}.`, "info", text);
		} catch {
			toast(
				`Could not copy ${what}. Select and copy the text manually.`,
				"err"
			);
		}
	};

	const ssh = vm.ssh_access;
	const ready = phase === "running";
	const host = ssh ? sshHost(ssh) : "";
	const cloudInit = usesCloudInit(phase, record);
	// a bare-metal server installs its operating system before its first boot
	const install = state?.install;
	function resolveMetalStep() {
		if (install) {
			if (
				["booting_installer", "installing_os", "finalizing_os"].includes(
					install
				)
			) {
				return 1;
			}
			if (["first_boot", "first_boot_tasks"].includes(install)) {
				return 2;
			}
			if (install === "installed") {
				return 3;
			}
			return 0;
		}
		return 0;
	}
	const metalStep = resolveMetalStep();
	function resolveSteps() {
		if (vm.metal) {
			return ["Assigned", "Installing", "First boot", "Ready"];
		}
		return cloudInit ? ["Assigned", "Booting", "Ready"] : ["Assigned", "Ready"];
	}
	const steps = resolveSteps();
	function resolveCurrent() {
		if (ready) {
			return steps.length;
		}
		if (vm.metal) {
			return metalStep;
		}
		return cloudInit ? 1 : 0;
	}
	const current = resolveCurrent();
	function resolveHeading() {
		if (vm.metal && phase === "building") {
			return [
				"Installing",
				"Hot Aisle is installing the operating system on your server. This takes a while.",
			];
		}
		if (!vm.metal && cloudInit && phase === "starting") {
			return HEAD.building;
		}
		return HEAD[phase];
	}
	const [head, sub] = resolveHeading();
	const mode = stageModeOf(phase, vm.metal || cloudInit);
	const style = {
		["--vt" as string]: morph
			? "launcher"
			: vtName("vm", machineKey(team.handle, vm)),
	};

	return {
		act,
		busy: supportAccess.isPending ? "Updating support access" : busy,
		copy,
		cost,
		current,
		end,
		ending,
		expanded,
		force,
		g,
		gpus,
		head,
		host,
		launched,
		minCost,
		minimumMin,
		mode,
		morph,
		now,
		onChanged,
		onEnded,
		onFocus,
		panel,
		phase,
		price,
		ranMs,
		ready,
		record,
		server,
		setForce,
		setPanel,
		ssh,
		state,
		steps,
		style,
		sub,
		supportAccess,
		team,
		toast,
		underMin,
		vm,
	};
}
export type TripContext = ReturnType<typeof useTrip>;
