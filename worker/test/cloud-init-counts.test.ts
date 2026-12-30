import { afterEach, expect, test, vi } from "vitest";
import { bootSelection } from "../src/cloud-init-counts";
import type { Env } from "../src/hotaisle";
import entrypoint from "../src/index";
import { env } from "./runtime";

const origin = "https://ui.test";
const vm = "/api/teams/lab/virtual_machines/";
const rebuild = `${vm}box/rebuild/`;
const fit = "https://hotaisle.xyz/api/model-fit/cloud-init.yaml";
const example = `${fit}?recipe=Qwen%2FExample&node=0`;
const demo = "https://hotaisle.xyz/private-inference/qwen3.yaml";
const preset =
	fit +
	"?model=Qwen%2FExample&engine=sglang&precision=bf16&context=4096&sequences=4";
const deployment = "195116dc-32ed-49e5-a738-5e2ad0cdd141";
const metadata = {
	recipe: "vllm-qwen",
	model: "Qwen/Qwen3",
	engine: "vLLM",
	label: "Qwen3 · vLLM",
	testedAt: null,
};
const catalog = {
	"recipe:Qwen/Example": metadata,
	"preset:qwen/example:sglang:bf16": {
		...metadata,
		recipe: "preset-sglang-bf16-qwen3",
		engine: "SGLang",
	},
	"/private-inference/qwen3.yaml": { ...metadata, recipe: "demo-qwen3" },
};
afterEach(() => {
	vi.restoreAllMocks();
});

function fixture() {
	const events: unknown[] = [];
	const bodies: string[] = [];
	const index = vi
		.spyOn(globalThis, "fetch")
		.mockImplementation(() => Promise.resolve(Response.json(catalog)));
	const bindings: Env = {
		...env,
		ATTRIBUTION_QUEUE: {
			send: (event) => {
				events.push(event);
				return Promise.resolve();
			},
		},
	};
	async function call(
		path: string,
		url: string,
		status = 200,
		id = deployment,
		tracked = false
	) {
		bindings.UPSTREAM = {
			fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
				bodies.push(await new Request(input, init).text());
				return status === 202
					? new Response(null, { status })
					: Response.json({ deployment_id: id }, { status });
			},
		} as Fetcher;
		const body = JSON.stringify({ user_data_url: url });
		const response = await entrypoint.fetch(
			new Request(origin + path, {
				method: "POST",
				body,
				headers: {
					Origin: origin,
					Authorization: "Token tok-alice",
					"Content-Type": "application/json",
					"X-Requested-With": "hotaisle-console",
					...(tracked ? { "X-Hot-Aisle-Visit": "a".repeat(32) } : {}),
				},
			}),
			bindings
		);
		return response;
	}
	return { call, events, index, bindings, bodies };
}

test("counts accepted public templates with no join keys and keeps the rental receipt independent", async () => {
	const { call, events, index, bodies } = fixture();
	const response = await call(vm, example, 200, deployment, true);
	expect(response.status).toBe(200);
	expect(await response.json()).toEqual({ deployment_id: deployment });
	expect(bodies[0]).toBe(JSON.stringify({ user_data_url: example }));
	expect((await call(rebuild, demo, 202)).status).toBe(202);
	await call(vm, preset, 201);
	await call(vm, example.replace("node=0", "node=1&omp=1"));
	expect(index).toHaveBeenCalledTimes(4);
	for (const [target, options] of index.mock.calls) {
		expect(target).toBe("https://hotaisle.xyz/cloud-init-catalog.json");
		expect(options).toEqual({ redirect: "error", signal: expect.anything() });
	}
	const receipts = events.filter(
		(event) => (event as { kind: string }).kind === "rental_created"
	);
	expect(receipts).toMatchObject([{ assignment: deployment }]);
	const counts = events.filter((event) => !receipts.includes(event));
	const base = {
		v: 1,
		at: Math.floor(Date.now() / 60_000) * 60_000,
		kind: "cloud_init_count",
		delivery: expect.any(String),
		action: "vm_create",
		file: "standard",
	};
	expect(counts).toEqual([
		{ ...base, ...metadata },
		{
			...base,
			...catalog["/private-inference/qwen3.yaml"],
			file: "private",
			action: "vm_rebuild",
		},
		{ ...base, ...catalog["preset:qwen/example:sglang:bf16"] },
		{ ...base, ...metadata, file: "node2_omp" },
	]);
});

test("never counts a failure, invalid receipt, unaccepted rebuild, private URL or unrelated action", async () => {
	const { call, index, events } = fixture();
	expect((await call(vm, example, 409)).status).toBe(409);
	await call(vm, example, 200, "invalid");
	await call(rebuild, demo, 200);
	await call("/api/teams/lab/bare_metal/", example);
	await call(`${vm}box/start/`, example);
	for (const url of [
		"https://private.test/user.yaml",
		`${demo}?token=private`,
		example.replace("https://", "https://user:pw@"),
		example.replace(".xyz", ".xyz.other"),
		`${example}&token=private`,
		`${example}&node=0`,
		`${example}#data`,
		example.replace("node=0", "x=1"),
		preset.replace("engine=sglang", "engine=other"),
		"relative",
		"",
	]) {
		expect(
			bootSelection(
				"POST",
				vm,
				new TextEncoder().encode(JSON.stringify({ user_data_url: url }))
			)
		).toBeUndefined();
	}
	expect(
		bootSelection("POST", vm, new TextEncoder().encode("{"))
	).toBeUndefined();
	expect(index).not.toHaveBeenCalled();
	await call(vm, example.replace("Example", "unknown"));
	expect(events).toEqual([]);
});

test("measurement failures never interrupt upstream success", async () => {
	const { call, index, events, bindings } = fixture();
	index.mockRejectedValueOnce(new Error("unavailable"));
	expect((await call(vm, example)).status).toBe(200);
	index.mockResolvedValueOnce(new Response(null, { status: 404 }));
	expect(await (await call(vm, example)).json()).toEqual({
		deployment_id: deployment,
	});
	bindings.ATTRIBUTION_QUEUE = {
		send: () => Promise.reject(new Error("unavailable")),
	};
	expect((await call(rebuild, demo, 202)).status).toBe(202);
	expect(events).toEqual([]);
});
