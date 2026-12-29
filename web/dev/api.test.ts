import { describe, expect, it } from "vitest";
import { machineKey } from "../../shared/machine-identity";
import { reservationReadings } from "../src/features/machines/reservation";
import type { VM, VMState } from "../src/lib/api";
import { PreviewAPI } from "./api";

const ORIGIN = "https://preview.localhost:8787";
const MACHINES = "/api/teams/preview/virtual_machines/";
function request(
	api: PreviewAPI,
	method: string,
	path: string,
	body?: unknown
) {
	return api.fetch(
		new Request(ORIGIN + path, {
			body: body === undefined ? undefined : JSON.stringify(body),
			method,
		})
	);
}
describe("development preview machine lifecycle", () => {
	it("updates member permissions in memory and reflects lost owner access", async () => {
		const api = new PreviewAPI("running");
		const path = "/api/teams/preview/members/preview%40example.invalid/";
		const updated = await request(api, "PATCH", path, { roles: ["user"] });
		expect(updated.status).toBe(200);
		expect(await updated.json()).toMatchObject({ roles: ["user"] });
		const team = await (
			await request(api, "GET", "/api/teams/preview/")
		).json();
		expect(team.effective_roles).toEqual(["user"]);
		expect(team.members[0].roles).toEqual(["user"]);
		expect(
			(await request(api, "PATCH", path, { roles: ["owner"] })).status
		).toBe(403);
		const reset = await (
			await request(new PreviewAPI("running"), "GET", "/api/teams/preview/")
		).json();
		expect(reset.members[0].roles).toEqual(["owner"]);
	});
	it("previews token permissions across three memberships and rejects unavailable grants", async () => {
		const api = new PreviewAPI("api-tokens");
		const account = await (await request(api, "GET", "/api/user/")).json();
		expect(
			account.teams.map((team: { handle: string }) => team.handle)
		).toEqual(["preview", "research", "finance"]);
		const base = "/api/user/api_keys/";
		const result = await request(api, "POST", base, {
			label: "Team automation",
			teams: [
				{ roles: ["operator"], team: "research" },
				{ roles: ["purchaser"], team: "finance" },
			],
			user_role: "user",
		});
		expect(result.status).toBe(200);
		expect((await result.json()).teams).toEqual([
			{ handle: "research", name: "Research", roles: ["operator"] },
			{ handle: "finance", name: "Finance", roles: ["purchaser"] },
		]);
		expect(
			(
				await request(api, "POST", base, {
					label: "Unavailable grant",
					teams: [{ roles: ["owner"], team: "finance" }],
					user_role: "user",
				})
			).status
		).toBe(422);
	});
	it("simulates token creation, editing, and revocation in memory without listing token values", async () => {
		const api = new PreviewAPI("running");
		const base = "/api/user/api_keys/";
		const created = await (
			await request(api, "POST", base, {
				label: "Automation",
				teams: [{ roles: ["owner"], team: "preview" }],
				user_role: "user",
			})
		).json();
		expect(created.token).toContain("simulated-token-not-a-real-credential");
		expect(await (await request(api, "GET", base)).text()).not.toContain(
			created.token
		);
		const edited = await (
			await request(api, "PATCH", `${base}${created.prefix}/`, {
				label: "Renamed",
				user_role: "user",
			})
		).json();
		expect(edited).toMatchObject({ label: "Renamed", teams: created.teams });
		expect(edited.token).toBeUndefined();
		expect(
			(await request(api, "DELETE", `${base}${created.prefix}/`)).status
		).toBe(204);
		expect(await (await request(api, "GET", base)).text()).not.toContain(
			created.prefix
		);
		expect(
			await (await request(new PreviewAPI("running"), "GET", base)).json()
		).toHaveLength(1);
	});
	it("simulates rebill edits and disabling without opening real payment setup", async () => {
		const api = new PreviewAPI("auto-rebill");
		const path = "/api/teams/preview/auto-rebill/";
		expect(await (await request(api, "GET", path)).json()).toMatchObject({
			can_update_settings: true,
			enabled: true,
		});
		const settings = {
			monthly_cap_cents: 100_000,
			rebill_amount_cents: 15_000,
			threshold_cents: 5000,
		};
		expect((await request(api, "PATCH", path, settings)).status).toBe(204);
		expect(await (await request(api, "GET", path)).json()).toMatchObject(
			settings
		);
		expect((await request(api, "DELETE", path)).status).toBe(204);
		expect(await (await request(api, "GET", path)).json()).toMatchObject({
			enabled: false,
		});
		expect((await request(api, "POST", path, settings)).status).toBe(501);
	});
	it("shows and clears the submitted amounts in the pending setup preview", async () => {
		const api = new PreviewAPI("auto-rebill-pending");
		const path = "/api/teams/preview/auto-rebill/";
		expect(await (await request(api, "GET", path)).json()).toMatchObject({
			can_disable: true,
			can_resume_setup: true,
			can_update_settings: false,
			enabled: false,
			monthly_cap_cents: 0,
			pending_settings: {
				monthly_cap_cents: 50_000,
				rebill_amount_cents: 10_000,
				threshold_cents: 5000,
			},
			rebill_amount_cents: 0,
			setup_pending: true,
			threshold_cents: 0,
		});
		expect((await request(api, "GET", `${path}setup/`)).status).toBe(501);
		expect((await request(api, "DELETE", path)).status).toBe(204);
		const status = await (await request(api, "GET", path)).json();
		expect(status).toMatchObject({
			can_resume_setup: false,
			enabled: false,
			setup_pending: false,
			state: "disabled",
		});
		expect(status).not.toHaveProperty("pending_settings");
	});
	it("keeps the active policy during payment-method setup until turned off", async () => {
		const api = new PreviewAPI("auto-rebill-replacement");
		const path = "/api/teams/preview/auto-rebill/";
		const status = await (await request(api, "GET", path)).json();
		expect(status).toMatchObject({
			can_disable: true,
			can_resume_setup: true,
			can_update_settings: false,
			cap_remaining_this_month_cents: 40_000,
			enabled: true,
			monthly_cap_cents: 50_000,
			pending_settings: {
				monthly_cap_cents: 75_000,
				rebill_amount_cents: 15_000,
				threshold_cents: 7500,
			},
			rebill_amount_cents: 10_000,
			setup_pending: true,
			threshold_cents: 5000,
		});
		expect(
			(await request(api, "PATCH", path, status.pending_settings)).status
		).toBe(409);
		expect((await request(api, "DELETE", path)).status).toBe(204);
		const cleared = await (await request(api, "GET", path)).json();
		expect(cleared).toMatchObject({
			can_resume_setup: false,
			enabled: false,
			setup_pending: false,
		});
		expect(cleared).not.toHaveProperty("pending_settings");
	});
	it("keeps a processing payment reserved after simulated autopay is turned off", async () => {
		const api = new PreviewAPI("auto-rebill-processing");
		const path = "/api/teams/preview/auto-rebill/";
		const payment = {
			cap_remaining_this_month_cents: 30_000,
			cap_reserved_this_month_cents: 10_000,
			state: "payment_processing",
		};
		expect(await (await request(api, "GET", path)).json()).toMatchObject({
			...payment,
			enabled: true,
		});
		expect((await request(api, "DELETE", path)).status).toBe(204);
		expect(await (await request(api, "GET", path)).json()).toMatchObject({
			...payment,
			enabled: false,
		});
	});
	it("simulates invitations in memory and keeps members when team details change", async () => {
		const api = new PreviewAPI("running");
		const invitation = {
			email: "Dana@example.invalid",
			name: "Dana Doe",
			roles: ["user", "operator"],
		};
		expect(
			(
				await request(
					api,
					"POST",
					"/api/teams/preview/members/invitations/",
					invitation
				)
			).status
		).toBe(204);
		const team = await (
			await request(api, "GET", "/api/teams/preview/")
		).json();
		expect(team.members).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					email: "dana@example.invalid",
					invitation: true,
					roles: ["user", "operator"],
				}),
			])
		);
		expect(
			(
				await request(
					api,
					"POST",
					"/api/teams/preview/members/invitations/",
					invitation
				)
			).status
		).toBe(409);
		expect(
			(
				await request(api, "POST", "/api/teams/preview/members/invitations/", {
					...invitation,
					email: "another@example.invalid",
					roles: ["admin"],
				})
			).status
		).toBe(422);
		const saved = await (
			await request(api, "PATCH", "/api/teams/preview/", { name: "New name" })
		).json();
		expect(saved.members).toEqual(team.members);
	});
	it("signs into only the fixture account after simulated email approval", async () => {
		const api = new PreviewAPI("sign-in");
		expect(
			await (await request(api, "GET", "/auth/status")).json()
		).toMatchObject({ signed_in: false });
		expect((await request(api, "GET", "/api/user/")).status).toBe(401);
		expect(
			(
				await request(api, "POST", "/auth/email/start", {
					email: "someone@example.com",
				})
			).status
		).toBe(422);
		api.approveEmail();
		expect((await request(api, "POST", "/auth/email/wait")).status).toBe(404);
		expect(
			(
				await request(api, "POST", "/auth/email/start", {
					email: "preview@example.invalid",
				})
			).status
		).toBe(200);
		expect(
			await (await request(api, "POST", "/auth/email/wait")).json()
		).toEqual({ done: false });
		api.approveEmail();
		expect(
			await (await request(api, "POST", "/auth/email/wait")).json()
		).toEqual({ done: true });
		expect(
			await (await request(api, "GET", "/auth/status")).json()
		).toMatchObject({ signed_in: true });
		expect((await request(api, "GET", "/api/user/")).status).toBe(200);
		expect(
			await (await request(api, "GET", "/api/user/")).json()
		).toMatchObject({ teams: [] });
		expect((await request(api, "GET", `${MACHINES}available/`)).status).toBe(
			403
		);
		expect(
			(
				await request(api, "POST", "/api/teams/", {
					handle: "bad handle",
					name: "Research",
				})
			).status
		).toBe(422);
		const created = await request(api, "POST", "/api/teams/", {
			handle: "research",
			name: "Research team",
		});
		const ownerRoles = ["owner", "purchaser", "operator", "user"];
		expect(await created.json()).toMatchObject({
			effective_roles: ownerRoles,
			handle: "research",
			name: "Research team",
			roles: ownerRoles,
		});
		expect(
			await (await request(api, "GET", "/api/user/")).json()
		).toMatchObject({ teams: [{ handle: "research" }] });
		expect(
			await (await request(api, "GET", "/api/teams/research/")).json()
		).toMatchObject({
			members: [
				{ email: "preview@example.invalid", roles: ownerRoles },
				{ email: "riley@example.invalid", roles: ["operator"] },
			],
		});
		expect(
			await (await request(api, "GET", "/api/teams/research/balance/")).json()
		).toMatchObject({ available_balance: 50_000 });
		const roles = ["operator", "user"];
		const member = await request(
			api,
			"PATCH",
			"/api/teams/research/members/riley%40example.invalid/",
			{ roles }
		);
		expect(member.status).toBe(200);
		expect(await member.json()).toMatchObject({
			email: "riley@example.invalid",
			roles,
		});
		expect(
			await (await request(api, "GET", "/api/teams/research/")).json()
		).toMatchObject({
			members: [
				{ email: "preview@example.invalid", roles: ownerRoles },
				{ email: "riley@example.invalid", roles },
			],
		});
		expect(
			await (await request(api, "GET", "/api/user/")).json()
		).toMatchObject({ teams: [{ effective_roles: ownerRoles }] });
		const tokensPath = "/api/user/api_keys/";
		expect(await (await request(api, "GET", tokensPath)).json()).toEqual([]);
		const tokenRequest = {
			label: "Research SSH",
			teams: [{ roles: ["user"], team: "research" }],
			user_role: "user",
		};
		const token = await request(api, "POST", tokensPath, tokenRequest);
		expect(token.status).toBe(200);
		expect(await token.json()).toMatchObject({
			label: "Research SSH",
			teams: [{ handle: "research", name: "Research team", roles: ["user"] }],
			user_role: "user",
		});
		expect(
			(
				await request(api, "POST", "/api/teams/", {
					handle: "another",
					name: "Another",
				})
			).status
		).toBe(409);
	});
	it.each([
		[1, 1],
		[2, 60],
		[4, 120],
	])(
		"uses HotManager's minimum for %s GPU(s): %s minutes",
		async (count, minimum) => {
			let now = Date.parse("2026-11-09T12:00:00Z");
			const api = new PreviewAPI("empty", () => now);
			const offers = await (
				await request(api, "GET", `${MACHINES}available/`)
			).json();
			expect(
				offers.find(
					(offer: { Specs: { gpus: { count: number }[] } }) =>
						offer.Specs.gpus[0].count === count
				).MinimumReservationMinutes
			).toBe(minimum);
			const machine = (await (
				await request(api, "POST", MACHINES, { gpus: [{ count }] })
			).json()) as VM;
			now += minimum * 60_000 - 1000;
			expect(
				(await request(api, "DELETE", `${MACHINES}${machine.name}/`)).status
			).toBe(409);
			now += 2000;
			expect(
				(await request(api, "DELETE", `${MACHINES}${machine.name}/`)).status
			).toBe(204);
		}
	);
	it("assigns a hot-staged VM without simulating a boot or rebuild", async () => {
		let now = Date.parse("2026-11-09T12:00:00Z");
		const api = new PreviewAPI("empty", () => now);
		const response = await request(api, "POST", MACHINES, {
			gpus: [{ count: 1 }],
		});
		const machine = (await response.json()) as VM;
		expect(machine.status).toBe("ready");
		expect(
			(
				await (
					await request(api, "GET", `${MACHINES}${machine.name}/state/`)
				).json()
			).state
		).toBe("starting");
		now += 2000;
		expect(
			(
				await (
					await request(api, "GET", `${MACHINES}${machine.name}/state/`)
				).json()
			).state
		).toBe("running");
		expect((await (await request(api, "GET", MACHINES)).json())[0].status).toBe(
			"ready"
		);
	});
	it("shows assignment, cloud-init booting and SSH readiness after a simulated launch", async () => {
		let now = Date.parse("2026-11-09T12:00:00Z");
		const api = new PreviewAPI("empty", () => now);
		expect(await (await request(api, "GET", MACHINES)).json()).toEqual([]);
		const response = await request(api, "POST", MACHINES, {
			gpus: [{ count: 2 }],
			user_data_url: "https://example.invalid/cloud-init.yaml",
		});
		const machine = (await response.json()) as VM;
		expect(machine.status).toBe("ready");
		expect(machine.ssh_access).toBeUndefined();
		now += 3500;
		let machines = (await (await request(api, "GET", MACHINES)).json()) as VM[];
		let power = (await (
			await request(api, "GET", `${MACHINES}${machine.name}/state/`)
		).json()) as VMState;
		expect(machines[0].status).toBe("rebuilding");
		expect(power.state).toBe("starting");
		now += 5000;
		machines = (await (await request(api, "GET", MACHINES)).json()) as VM[];
		power = (await (
			await request(api, "GET", `${MACHINES}${machine.name}/state/`)
		).json()) as VMState;
		expect(power.state).toBe("running");
		expect(machines[0].ssh_access?.dns_name).toBe("preview-001.invalid");
	});
	it("seeds a mixed VM list with ready, cloud-init and assigned machines", async () => {
		const api = new PreviewAPI("multiple");
		const machines = (await (
			await request(api, "GET", MACHINES)
		).json()) as VM[];
		expect(machines).toHaveLength(3);
		const power = await Promise.all(
			machines.map(
				async (machine) =>
					(
						await request(api, "GET", `${MACHINES}${machine.name}/state/`)
					).json() as Promise<VMState>
			)
		);
		expect(power.map((item) => item.state)).toEqual([
			"running",
			"starting",
			"starting",
		]);
		expect(machines[2].ssh_access).toBeUndefined();
		expect(
			api.initialRecords().machines[machineKey("preview", machines[2])]?.image
		).toBe("standard");
	});
	it("shows increasing estimated cost as soon as the Running scenario opens", async () => {
		const now = Date.now();
		const api = new PreviewAPI("running", () => now);
		const [machine] = (await (
			await request(api, "GET", MACHINES)
		).json()) as VM[];
		const initial = reservationReadings(machine, now);
		expect(initial.underMin).toBe(false);
		expect(reservationReadings(machine, now + 60_000).cost).toBeGreaterThan(
			initial.cost ?? Number.POSITIVE_INFINITY
		);
	});
	it("requires minimum-charge confirmation to release a new machine", async () => {
		const api = new PreviewAPI("empty");
		const launched = await request(api, "POST", MACHINES, {
			gpus: [{ count: 2 }],
		});
		const machine = (await launched.json()) as VM;
		const path = `${MACHINES}${machine.name}/`;
		expect((await request(api, "DELETE", path)).status).toBe(409);
		expect((await request(api, "DELETE", `${path}?force=true`)).status).toBe(
			204
		);
		expect(await (await request(api, "GET", MACHINES)).json()).toEqual([]);
	});
	it("keeps failed launches failed and never creates a machine", async () => {
		const api = new PreviewAPI("launch-error");
		expect(
			(await request(api, "POST", MACHINES, { gpus: [{ count: 2 }] })).status
		).toBe(503);
		expect(await (await request(api, "GET", MACHINES)).json()).toEqual([]);
	});
	it("seeds browser-only history without providing records endpoints", async () => {
		const api = new PreviewAPI("history");
		expect(api.initialRecords().history).toHaveLength(200);
		expect(
			(
				await request(api, "POST", "/records/history", {
					name: "retired",
					team: "preview",
				})
			).status
		).toBe(501);
	});
	it("gives the walkthrough prior runs without adding active machines", () => {
		const records = new PreviewAPI("sign-in").initialRecords();
		expect(records.history.map((run) => run.name)).toEqual([
			"previous-001",
			"previous-002",
		]);
		expect(records.machines).toEqual({});
	});
	it("refuses checkout and unknown endpoints instead of forwarding them", async () => {
		const api = new PreviewAPI("empty");
		expect(
			(
				await request(api, "POST", "/api/teams/preview/purchase-credits/", {
					cents: 5000,
				})
			).status
		).toBe(501);
		expect(
			(await request(api, "GET", "/api/teams/real-team/virtual_machines/"))
				.status
		).toBe(501);
	});
});
