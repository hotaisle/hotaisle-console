import { minimumReservationMinutes } from "../../../../shared/availability";
import type { Balance, VM } from "../../lib/api";

// The balance is team-wide and refreshes independently of the machine list.
export function singleMachineRate(list: VM[], balance?: Balance) {
	if (list.length !== 1 || !balance) {
		return;
	}
	const { metal } = list[0];
	if (
		balance.bare_metal_server_count === (metal ? 1 : 0) &&
		balance.virtual_machine_count === (metal ? 0 : 1)
	) {
		return balance.hourly_rate;
	}
}

export function reservationStart(vm: VM): number | undefined {
	const started = vm.reservation?.started_at;
	const value = started ? Date.parse(started) : Number.NaN;
	return Number.isFinite(value) ? value : undefined;
}

export function reservationReadings(
	vm: VM,
	now: number,
	fallbackRate?: number
) {
	const launched = reservationStart(vm);
	const price = vm.reservation?.hourly_rate_cents ?? fallbackRate;
	const minimumMin =
		vm.reservation?.minimum_reservation_minutes ??
		(launched === undefined
			? undefined
			: minimumReservationMinutes(vm, vm.metal));
	const ranMs =
		launched === undefined ? undefined : Math.max(0, now - launched);
	const underMin =
		ranMs !== undefined &&
		minimumMin !== undefined &&
		ranMs < minimumMin * 60_000;
	const cost =
		ranMs !== undefined && price !== undefined && minimumMin !== undefined
			? (Math.max(ranMs, minimumMin * 60_000) * price) / 3_600_000
			: undefined;
	return { cost, launched, minimumMin, price, ranMs, underMin };
}
