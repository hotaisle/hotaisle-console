import {
	act,
	fireEvent,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { previewHostKeys } from "../../../dev/ssh-host-keys";
import { mockNativeDialogs } from "../../../test/native-dialog";
import { renderWithQuery } from "../../../test/render";
import { ToastHost } from "../../components/ui/toast";
import type { Team, VM } from "../../lib/api";
import { APIError, api } from "../../lib/api";
import { at } from "./formatting";
import { Trip } from "./trip";
import type { TripProps } from "./use-trip";

function ConfirmButton({
	label,
	onConfirm,
}: {
	label: string;
	onConfirm: () => void;
}) {
	return (
		<button onClick={onConfirm} type="button">
			{label}
		</button>
	);
}
vi.mock("../../components/ui/hold-button", () => ({
	HoldButton: ConfirmButton,
}));
const TEAM: Team = {
	effective_roles: ["owner"],
	handle: "lab",
	name: "Lab",
	roles: ["owner"],
};
const MACHINE: VM = {
	cpu_cores: 16,
	deployment_id: "fixture-deployment",
	disk_capacity: 100,
	gpus: [{ count: 1, manufacturer: "AMD", model: "MI300X" }],
	ip_address: "192.0.2.1",
	name: "vm-fixture",
	ram_capacity: 64,
	status: "ready",
};
const RELEASE_ERROR = /Couldn't end it/u;
mockNativeDialogs();
function props(): TripProps {
	return {
		expanded: true,
		morph: false,
		onChanged: vi.fn(),
		onEnded: vi.fn(),
		onFocus: vi.fn(),
		record: {
			launched_at: new Date(Date.now() - 60_000).toISOString(),
			name: MACHINE.name,
			team: TEAM.handle,
		},
		state: { host: "server-fixture", state: "running" },
		team: TEAM,
		vm: {
			...MACHINE,
			reservation: {
				hourly_rate_cents: 300,
				minimum_reservation_minutes: 30,
				started_at: new Date(Date.now() - 60_000).toISOString(),
			},
		},
	};
}
describe("API reservation counters", () => {
	it.each([false, true])(
		"shows reservation duration and minimum-inclusive cost without browser history (metal=%s)",
		async (metal) => {
			vi.useFakeTimers();
			const input = props();
			const resource = {
				...MACHINE,
				reservation: {
					hourly_rate_cents: 2712,
					minimum_reservation_minutes: metal ? 480 : 30,
					started_at: new Date(Date.now() - 3_600_000).toISOString(),
				},
			};
			vi.stubGlobal(
				"fetch",
				vi
					.fn()
					.mockResolvedValueOnce(Response.json(metal ? [] : [resource]))
					.mockResolvedValueOnce(Response.json(metal ? [resource] : []))
			);
			try {
				[input.vm] = await api.vms("lab");
			} finally {
				vi.unstubAllGlobals();
			}
			input.record = undefined;
			const view = renderWithQuery(
				<ToastHost>
					<Trip {...input} />
				</ToastHost>
			);
			expect(
				screen.getByRole("img", { name: "reserved for 1 hour" })
			).toBeInTheDocument();
			expect(
				screen.getByRole("img", {
					name: `estimated cost ${metal ? "$216.96" : "$27.12"}, including the minimum reservation`,
				})
			).toBeInTheDocument();
			view.rerender(
				<ToastHost>
					<Trip {...input} state={{ host: "server-fixture", state: "off" }} />
				</ToastHost>
			);
			act(() => vi.advanceTimersByTime(60_000));
			expect(
				screen.getByRole("img", { name: "reserved for 1 hour 1 minute" })
			).toBeInTheDocument();
			expect(
				screen.getByRole("img", {
					name: `estimated cost ${metal ? "$216.96" : "$27.57"}, including the minimum reservation`,
				})
			).toBeInTheDocument();
		}
	);
	it.each([false, true])(
		"shows the assignment start without estimating a cost from history (metal=%s)",
		(metal) => {
			const start = Date.now() - 3_600_000;
			const input = props();
			input.vm = {
				...MACHINE,
				metal,
				reservation: { started_at: new Date(start).toISOString() },
			};
			renderWithQuery(
				<ToastHost>
					<Trip {...input} />
				</ToastHost>
			);

			expect(screen.getByText(`Launched ${at(start)}`)).toBeInTheDocument();
			expect(
				screen.getByRole("img", { name: "reserved for 1 hour" })
			).toBeInTheDocument();
			expect(
				screen.getByRole("img", { name: "cost unknown" })
			).toBeInTheDocument();
		}
	);
	it("does not substitute saved history when API timing and pricing are unknown", () => {
		const input = props();
		input.vm = { ...MACHINE };
		input.record = {
			...input.record,
			name: MACHINE.name,
			price_cents: 999,
			team: TEAM.handle,
		};
		renderWithQuery(
			<ToastHost>
				<Trip {...input} />
			</ToastHost>
		);
		expect(
			screen.getByRole("img", {
				name: "Reservation start unavailable from the API",
			})
		).toBeInTheDocument();
		expect(
			screen.getByRole("img", { name: "cost unknown" })
		).toBeInTheDocument();
	});
	it("uses refreshed API facts, preserves a zero price, and clamps a future start", () => {
		const input = props();
		input.fallbackRate = 2712;
		input.vm = {
			...MACHINE,
			reservation: {
				hourly_rate_cents: 0,
				minimum_reservation_minutes: 480,
				started_at: new Date(Date.now() + 60_000).toISOString(),
			},
		};
		const view = renderWithQuery(
			<ToastHost>
				<Trip {...input} />
			</ToastHost>
		);
		expect(
			screen.getByRole("img", { name: "reserved for no time" })
		).toBeInTheDocument();
		expect(
			screen.getByRole("img", {
				name: "estimated cost $0.00, including the minimum reservation",
			})
		).toBeInTheDocument();
		view.rerender(
			<ToastHost>
				<Trip
					{...input}
					vm={{
						...input.vm,
						reservation: {
							hourly_rate_cents: 300,
							minimum_reservation_minutes: 30,
							started_at: new Date(Date.now() - 60_000).toISOString(),
						},
					}}
				/>
			</ToastHost>
		);
		expect(
			screen.getByRole("img", { name: "reserved for 1 minute" })
		).toBeInTheDocument();
		expect(
			screen.getByRole("img", {
				name: "estimated cost $1.50, including the minimum reservation",
			})
		).toBeInTheDocument();
	});
});
afterEach(() => {
	vi.useRealTimers();
});
describe("machine startup status", () => {
	it.each([
		{
			image: "standard",
			label: "Assigned",
			status: "ready",
			step: "Step 1 of 2: Assigned",
		},
		{
			image: "vllm",
			label: "Booting",
			status: "rebuilding",
			step: "Step 2 of 3: Booting",
		},
		{
			image: "custom",
			label: "Booting",
			status: "ready",
			step: "Step 2 of 3: Booting",
		},
	] as const)(
		"uses the API readiness for $image without inventing setup phases",
		({ image, status, label, step }) => {
			const input = props();
			input.record = {
				...input.record,
				image,
				name: MACHINE.name,
				team: TEAM.handle,
			};
			input.vm = { ...input.vm, status };
			input.state = { host: "server-fixture", state: "starting" };
			const view = renderWithQuery(
				<ToastHost>
					<Trip {...input} />
				</ToastHost>
			);
			expect(screen.getByRole("heading", { name: label })).toBeInTheDocument();
			expect(screen.getByRole("list", { name: step })).toBeInTheDocument();
			expect(screen.queryByText("Setting up")).not.toBeInTheDocument();
			view.rerender(
				<ToastHost>
					<Trip
						{...input}
						state={{ host: "server-fixture", state: "running" }}
						vm={{ ...input.vm, status: "ready" }}
					/>
				</ToastHost>
			);
			expect(
				screen.getByRole("heading", { name: "Ready" })
			).toBeInTheDocument();
			expect(screen.queryByRole("list")).not.toBeInTheDocument();
		}
	);
	it.each([false, true])(
		"uses machine-specific operations (metal=%s)",
		(metal) => {
			const input = props();
			input.vm = { ...input.vm, metal };
			const view = renderWithQuery(
				<ToastHost>
					<Trip {...input} />
				</ToastHost>
			);
			fireEvent.click(
				screen.getByRole("button", { name: "Server Operations" })
			);
			expect(
				screen.queryAllByRole("button", { name: "Graceful shutdown" })
			).toHaveLength(metal ? 1 : 0);
			expect(
				screen.queryAllByRole("button", { name: "Warm reboot" })
			).toHaveLength(metal ? 1 : 0);
			act(() => (screen.getByRole("dialog") as HTMLDialogElement).close());
			view.rerender(
				<ToastHost>
					<Trip {...input} state={{ host: "server-fixture", state: "off" }} />
				</ToastHost>
			);
			expect(
				screen.getByRole("heading", { name: "Powered off" })
			).toBeInTheDocument();
			expect(
				screen.queryAllByRole("heading", { name: "Unavailable" })
			).toHaveLength(0);
			expect(screen.getByRole("button", { name: "End" })).toBeInTheDocument();
		}
	);
	it.each(["off", "stopped", "shutoff", "paused", "failed"])(
		"hides startup progress for %s machines and restores it when starting",
		(state) => {
			const input = props();
			input.state = { host: "server-fixture", state };
			input.vm = {
				...input.vm,
				ssh_access: {
					dns_name: "machine.example.invalid",
					ip_address: "192.0.2.42",
					port: 22,
				},
			};
			const view = renderWithQuery(
				<ToastHost>
					<Trip {...input} />
				</ToastHost>
			);
			expect(screen.queryByRole("list")).not.toBeInTheDocument();
			expect(screen.queryByText("Booting")).not.toBeInTheDocument();
			expect(screen.getByText("Reserved")).toBeInTheDocument();
			expect(
				screen.queryByRole("button", { name: "Copy" })
			).not.toBeInTheDocument();
			expect(
				screen.queryByText("ssh hotaisle@machine.example.invalid")
			).not.toBeInTheDocument();
			fireEvent.click(
				screen.getByRole("button", { name: "Server Operations" })
			);
			expect(
				screen.queryByRole("button", { name: "Copy SSH config" })
			).not.toBeInTheDocument();
			act(() => (screen.getByRole("dialog") as HTMLDialogElement).close());
			view.rerender(
				<ToastHost>
					<Trip
						{...input}
						state={{ host: "server-fixture", state: "starting" }}
					/>
				</ToastHost>
			);
			expect(
				screen.getByRole("list", { name: "Step 1 of 2: Assigned" })
			).toBeInTheDocument();
		}
	);
});
describe("SSH host keys", () => {
	function running(port = 22) {
		const input = props();
		input.team = { ...TEAM, effective_roles: ["user"], roles: ["user"] };
		input.vm = {
			...input.vm,
			ssh_access: { dns_name: "", ip_address: "192.0.2.1", port },
		};
		return input;
	}

	it.each([
		[22, "192.0.2.1"],
		[2222, "[192.0.2.1]:2222"],
	] as const)(
		"shares the pending background check and copies matching entries on port %i",
		async (port, address) => {
			const user = userEvent.setup();
			const observed = new Date(2026, 11, 28, 20, 18, 54);
			const keys = previewHostKeys(observed.getTime());
			let finish: (() => void) | undefined;
			const pending = new Promise<typeof keys>((resolve) => {
				finish = () => resolve(keys);
			});
			const lookup = vi.spyOn(api, "sshHostKeys").mockReturnValue(pending);
			const input = running(port);
			renderWithQuery(
				<ToastHost>
					<Trip {...input} />
				</ToastHost>
			);
			expect(lookup).toHaveBeenCalledWith("lab", input.vm, "low");
			expect(screen.queryByText("Checking SSH host keys…")).toBeNull();
			await user.click(screen.getByText("SSH host keys"));
			expect(await screen.findByText("Checking SSH host keys…")).toHaveRole(
				"status"
			);
			expect(lookup).toHaveBeenCalledOnce();
			finish?.();
			const observation = within(await screen.findByRole("figure"));
			for (const key of keys.host_keys) {
				expect(observation.getByText(key.fingerprint)).toBeVisible();
			}
			expect(observation.getByText(observed.toLocaleString())).toBeVisible();
			await user.click(screen.getByText("Public keys for known_hosts"));
			const entries = keys.host_keys
				.map((key) => `${address} ${key.type} ${key.public_key}`)
				.join("\n");
			expect(
				screen.getByText((_, node) => node?.textContent === entries)
			).toBeVisible();
			await user.click(screen.getByRole("button", { name: "Copy entries" }));
			expect(await navigator.clipboard.readText()).toBe(entries);
			expect(
				await screen.findByRole("button", { name: "Copied" })
			).toBeVisible();
		}
	);
	it("reuses fresh keys but never shows them for a replacement machine", async () => {
		const user = userEvent.setup();
		const first = previewHostKeys(Date.now());
		const next = previewHostKeys(Date.now() + 1000);
		next.host_keys.shift();
		const lookup = vi
			.spyOn(api, "sshHostKeys")
			.mockResolvedValueOnce(first)
			.mockResolvedValueOnce(next);
		const input = running();
		const view = renderWithQuery(
			<ToastHost>
				<Trip {...input} />
			</ToastHost>
		);
		await waitFor(() => expect(view.client.isFetching()).toBe(0));
		const summary = screen.getByText("SSH host keys");
		const { fingerprint } = first.host_keys[0];
		expect(screen.queryByText(fingerprint)).toBeNull();
		await user.click(summary);
		expect(await screen.findByText(fingerprint)).toBeVisible();
		await user.click(summary);
		await waitFor(() => expect(screen.queryByText(fingerprint)).toBeNull());
		await user.click(summary);
		expect(await screen.findByText(fingerprint)).toBeVisible();
		expect(lookup).toHaveBeenCalledOnce();
		view.rerender(
			<ToastHost>
				<Trip {...input} vm={{ ...input.vm, deployment_id: "replacement" }} />
			</ToastHost>
		);
		expect(screen.queryByText(fingerprint)).toBeNull();
		expect(
			await screen.findByText(next.host_keys[0].fingerprint)
		).toBeVisible();
		expect(screen.queryByText(fingerprint)).toBeNull();
		vi.setSystemTime(Date.now() + 6 * 60_000);
		view.rerender(
			<ToastHost>
				<Trip {...input} />
			</ToastHost>
		);
		expect(await screen.findByText(fingerprint)).toBeVisible();
		expect(lookup).toHaveBeenCalledTimes(2);
	});
	it("discards cached keys when the same deployment is reinstalled", async () => {
		const user = userEvent.setup();
		const before = previewHostKeys(Date.now());
		const after = previewHostKeys(Date.now() + 1000);
		after.host_keys.shift();
		vi.spyOn(api, "sshHostKeys")
			.mockResolvedValueOnce(before)
			.mockResolvedValueOnce(after);
		const input = running();
		const view = renderWithQuery(
			<ToastHost>
				<Trip {...input} />
			</ToastHost>
		);
		await user.click(screen.getByText("SSH host keys"));
		expect(
			await screen.findByText(before.host_keys[0].fingerprint)
		).toBeVisible();
		view.rerender(
			<ToastHost>
				<Trip {...input} vm={{ ...input.vm, status: "rebuilding" }} />
			</ToastHost>
		);
		view.rerender(
			<ToastHost>
				<Trip {...input} />
			</ToastHost>
		);
		await user.click(screen.getByText("SSH host keys"));
		expect(
			await screen.findByText(after.host_keys[0].fingerprint)
		).toBeVisible();
		expect(screen.queryByText(before.host_keys[0].fingerprint)).toBeNull();
	});
	it("checks again after a successful rebuild even before the next machine poll", async () => {
		const user = userEvent.setup();
		const input = running();
		input.team = TEAM;
		const keys = previewHostKeys(Date.now());
		const lookup = vi.spyOn(api, "sshHostKeys").mockResolvedValue(keys);
		vi.spyOn(api, "rebuild").mockResolvedValue(undefined);
		renderWithQuery(
			<ToastHost>
				<Trip {...input} />
			</ToastHost>
		);
		await user.click(screen.getByRole("button", { name: "Server Operations" }));
		await user.click(screen.getByRole("button", { name: "Rebuild VM" }));
		await user.click(screen.getByRole("button", { name: "Hold to rebuild" }));
		await waitFor(() => expect(lookup).toHaveBeenCalledTimes(2));
		expect(input.onChanged).toHaveBeenCalledOnce();
	});
	it("keeps a failed background check quiet and retries when opened", async () => {
		const user = userEvent.setup();
		const keys = previewHostKeys(Date.now());
		const lookup = vi
			.spyOn(api, "sshHostKeys")
			.mockRejectedValueOnce(new APIError(504, "private diagnostic"))
			.mockResolvedValueOnce(keys);
		const input = running();
		const { client } = renderWithQuery(
			<ToastHost>
				<Trip {...input} />
			</ToastHost>
		);
		await waitFor(() => expect(client.isFetching()).toBe(0));
		expect(screen.queryByRole("alert")).toBeNull();
		await user.click(screen.getByText("SSH host keys"));
		expect(
			await screen.findByText(keys.host_keys[0].fingerprint)
		).toBeVisible();
		expect(lookup).toHaveBeenLastCalledWith("lab", input.vm, "auto");
	});
	it.each([
		[409, "isn’t ready"],
		[502, "reach the SSH service"],
		[504, "timed out"],
	] as const)(
		"discards old fingerprints when a new check fails with %i",
		async (status, message) => {
			const user = userEvent.setup();
			const keys = previewHostKeys(Date.UTC(2026, 11, 28));
			vi.spyOn(api, "sshHostKeys")
				.mockResolvedValueOnce(keys)
				.mockRejectedValueOnce(new APIError(status, "private diagnostic"));
			renderWithQuery(
				<ToastHost>
					<Trip {...running()} />
				</ToastHost>
			);
			const summary = screen.getByText("SSH host keys");
			const { fingerprint } = keys.host_keys[0];
			await user.click(summary);
			expect(await screen.findByText(fingerprint)).toBeVisible();
			await user.click(summary);
			await waitFor(() => expect(screen.queryByText(fingerprint)).toBeNull());
			vi.setSystemTime(Date.now() + 11 * 60_000);
			await user.click(summary);
			const notice = await screen.findByRole("alert");
			expect(notice).toHaveTextContent(message);
			expect(notice).not.toHaveTextContent("private diagnostic");
			expect(screen.queryByText(fingerprint)).toBeNull();
			expect(screen.queryByText("Copy entries")).toBeNull();
		}
	);
});
describe("machine release", () => {
	it("includes the local minimum in the receipt without forcing a release", async () => {
		vi.useFakeTimers();
		const release = vi.spyOn(api, "release").mockResolvedValue(undefined);
		const input = props();
		input.fallbackRate = 2712;
		input.vm = {
			...MACHINE,
			metal: true,
			reservation: { started_at: new Date(Date.now() - 60_000).toISOString() },
		};
		renderWithQuery(
			<ToastHost>
				<Trip {...input} />
			</ToastHost>
		);
		fireEvent.click(screen.getByRole("button", { name: "End" }));
		expect(screen.getByRole("dialog")).toHaveTextContent(
			"Estimated total: $216.96"
		);
		fireEvent.click(screen.getByRole("button", { name: "Hold to end" }));
		await act(async () => {
			await vi.advanceTimersByTimeAsync(300);
		});
		expect(release).toHaveBeenCalledWith("lab", input.vm, false);
		expect(input.onEnded).toHaveBeenCalledWith(
			expect.objectContaining({
				cents: 21_696,
				minimum_applied: true,
				price_cents: 2712,
			})
		);
	});
	it("shows usage billing after a 1-GPU VM's one-minute minimum", () => {
		const input = props();
		input.vm = {
			...input.vm,
			reservation: {
				hourly_rate_cents: 300,
				minimum_reservation_minutes: 1,
				started_at: new Date(Date.now() - 120_000).toISOString(),
			},
		};
		renderWithQuery(
			<ToastHost>
				<Trip {...input} />
			</ToastHost>
		);
		fireEvent.click(screen.getByRole("button", { name: "End" }));
		const confirmation = screen.getByRole("dialog", {
			name: "End this machine",
		});
		expect(confirmation).toHaveTextContent("billing stops");
		expect(confirmation).not.toHaveTextContent("billed for at least");
	});
	it("lets the keyboard reach both end actions and restores details on cancel", async () => {
		vi.spyOn(api, "sshHostKeys").mockResolvedValue(previewHostKeys(Date.now()));
		const input = props();
		input.vm = { ...input.vm, description: "An existing upstream description" };
		input.vm = {
			...input.vm,
			ssh_access: {
				dns_name: "a-long-machine-name.example.invalid",
				ip_address: "192.0.2.42",
				port: 2222,
			},
		};
		renderWithQuery(
			<ToastHost>
				<Trip {...input} />
			</ToastHost>
		);
		expect(
			screen.getByText(
				"ssh -p 2222 hotaisle@a-long-machine-name.example.invalid"
			)
		).toBeInTheDocument();
		expect(
			screen.queryByRole("link", { name: "Open in Terminal" })
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("textbox", { name: "Notes" })
		).not.toBeInTheDocument();
		const user = userEvent.setup();
		fireEvent.click(screen.getByRole("button", { name: "End" }));
		expect(
			screen.queryByText(
				"ssh -p 2222 hotaisle@a-long-machine-name.example.invalid"
			)
		).not.toBeInTheDocument();
		await user.tab();
		expect(screen.getByRole("button", { name: "Hold to end" })).toHaveFocus();
		await user.tab();
		expect(
			screen.getByRole("button", { name: "Keep it running" })
		).toHaveFocus();
		await user.keyboard("{Enter}");
		expect(
			screen.getByText(
				"ssh -p 2222 hotaisle@a-long-machine-name.example.invalid"
			)
		).toBeInTheDocument();
	});
	it("keeps a failed release visible and never emits a successful receipt", async () => {
		vi.spyOn(api, "release").mockRejectedValue(new Error("Release refused"));
		const input = props();
		renderWithQuery(
			<ToastHost>
				<Trip {...input} />
			</ToastHost>
		);
		fireEvent.click(screen.getByRole("button", { name: "End" }));
		expect(
			screen.getByRole("dialog", { name: "End this machine" })
		).toHaveTextContent("deletes");
		fireEvent.click(screen.getByRole("button", { name: "Hold to end" }));
		expect(await screen.findByText(RELEASE_ERROR)).toHaveTextContent(
			"Release refused"
		);
		expect(input.onEnded).not.toHaveBeenCalled();
		expect(screen.getByRole("article")).toHaveAccessibleName(
			"vm-fixture: Ready"
		);
	});
	it("releases rather than powering off and estimates the minimum charge only after success", async () => {
		vi.useFakeTimers();
		const release = vi.spyOn(api, "release").mockResolvedValue(undefined);
		const power = vi.spyOn(api, "power");
		const input = props();
		input.vm = { ...input.vm, description: "Existing upstream description" };
		input.record = {
			launched_at: new Date(Date.now() - 9 * 3_600_000).toISOString(),
			name: MACHINE.name,
			price_cents: 999,
			team: TEAM.handle,
		};
		renderWithQuery(
			<ToastHost>
				<Trip {...input} />
			</ToastHost>
		);
		fireEvent.click(screen.getByRole("button", { name: "End" }));
		fireEvent.click(screen.getByRole("button", { name: "Hold to end" }));
		await act(async () => {
			await Promise.resolve();
		});
		expect(release).toHaveBeenCalledWith(
			"lab",
			expect.objectContaining({ name: "vm-fixture" }),
			true
		);
		expect(power).not.toHaveBeenCalled();
		expect(input.onEnded).not.toHaveBeenCalled();
		act(() => {
			vi.advanceTimersByTime(300);
		});
		expect(input.onEnded).toHaveBeenCalledWith(
			expect.objectContaining({
				cents: 150,
				minimum_applied: true,
				name: "vm-fixture",
				started_at: input.vm.reservation?.started_at,
			})
		);
		expect(input.onEnded).not.toHaveBeenCalledWith(
			expect.objectContaining({ note: expect.anything() })
		);
	});
});
