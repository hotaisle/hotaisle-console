import { describe, expect, it, vi } from "vitest";
import { previewHostKeys } from "../../dev/ssh-host-keys";
import { api } from "./api";

const observation = previewHostKeys(Date.UTC(2026, 11, 28));
const [ed, ec] = observation.host_keys;

describe("SSH host key observations", () => {
	it.each([
		[true, "bare_metal"],
		[false, "virtual_machines"],
	] as const)(
		"reads %s by deployment ID or legacy name",
		async (metal, kind) => {
			const fetcher = vi.fn(async () => Response.json(observation));
			vi.stubGlobal("fetch", fetcher);
			const machine = { metal, name: "machine #1" };
			await expect(
				api.sshHostKeys("my team", { ...machine, deployment_id: "id/1" }, "low")
			).resolves.toEqual(observation);
			await api.sshHostKeys("my team", machine);
			for (const address of ["id%2F1", "machine%20%231"]) {
				expect(fetcher).toHaveBeenCalledWith(
					`/api/teams/my%20team/${kind}/${address}/ssh_host_keys/`,
					expect.objectContaining({
						method: "GET",
						priority: address === "id%2F1" ? "low" : undefined,
					})
				);
			}
		}
	);
	it.each([
		{ host_keys: [] },
		{ observed_at: "not a timestamp" },
		{ host_keys: [ed, { ...ec, fingerprint: ed.fingerprint }] },
		{ host_keys: [{ ...ed, type: "ssh-rsa" }] },
		{ host_keys: [{ ...ed, public_key: `${ed.public_key}\n` }] },
		{ host_keys: [{ ...ed, public_key: "not base64!" }] },
	])(
		"rejects an invalid observation before any entry is usable: %j",
		async (bad) => {
			vi.stubGlobal("fetch", async () =>
				Response.json({ ...observation, ...bad })
			);
			await expect(
				api.sshHostKeys("lab", { name: "machine" })
			).rejects.toThrow();
		}
	);
});
