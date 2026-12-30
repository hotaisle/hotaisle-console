import { hasAssignment } from "./attribution";
import type { Env } from "./hotaisle";

const CATALOG = "https://hotaisle.xyz/cloud-init-catalog.json";
const VM = /^\/api\/teams\/[^/]+\/virtual_machines\/(?:[^/]+\/rebuild\/)?$/u;
const PRIVATE = /^\/private-inference\/[a-z0-9-]+\.yaml$/u;
const DIGITS = /^\d+$/u;
const MINUTE = 60_000;

function preset(query: URLSearchParams) {
	const engine = query.get("engine");
	const precision = query.get("precision");
	const model = query.get("model");
	if (
		!(
			model &&
			(engine === "sglang" || engine === "vllm") &&
			(precision === "fp8" || precision === "bf16") &&
			DIGITS.test(query.get("context") ?? "") &&
			DIGITS.test(query.get("sequences") ?? "")
		)
	) {
		return;
	}
	return `preset:${model.toLowerCase()}:${engine}:${precision}`;
}

// Classify in memory. Never fetch a submitted URL or send it to the catalog.
function template(input: unknown) {
	if (typeof input !== "string" || input.length > 2048) {
		return;
	}
	const url = new URL(input);
	if (
		url.origin !== "https://hotaisle.xyz" ||
		url.username ||
		url.password ||
		url.hash
	) {
		return;
	}
	const params = url.searchParams;
	if (PRIVATE.test(url.pathname) && !url.search) {
		return { key: url.pathname, file: "private" };
	}
	if (url.pathname !== "/api/model-fit/cloud-init.yaml") {
		return;
	}
	return fitTemplate(params);
}

function fitTemplate(params: URLSearchParams) {
	const omp = params.get("omp") === "1";
	const example = params.get("recipe");
	if (params.size !== (example ? 2 : 5) + Number(omp)) {
		return;
	}
	if (!example) {
		const key = preset(params);
		return key ? { key, file: omp ? "omp" : "standard" } : undefined;
	}
	const node = params.get("node");
	if (node === "1") {
		return { key: `recipe:${example}`, file: omp ? "node2_omp" : "node2" };
	}
	if (node === "0") {
		return { key: `recipe:${example}`, file: omp ? "omp" : "standard" };
	}
}

export function bootSelection(method: string, path: string, body?: Uint8Array) {
	if (!(body?.length && method === "POST" && VM.test(path))) {
		return;
	}
	try {
		const input = JSON.parse(new TextDecoder().decode(body)) as {
			user_data_url?: unknown;
		};
		const match = template(input.user_data_url);
		if (match) {
			return {
				...match,
				action: path.endsWith("/rebuild/") ? "vm_rebuild" : "vm_create",
			};
		}
	} catch {
		// The API owns validation. Unmatched or private configurations are never counted.
	}
}

interface Entry {
	engine: string;
	label: string;
	model: string;
	recipe: string;
	testedAt: number | null;
}

export async function recordBoot(
	queue: Env["ATTRIBUTION_QUEUE"],
	selection: ReturnType<typeof bootSelection>,
	response: Response
) {
	if (!(queue && selection)) {
		return;
	}
	try {
		const { key, file, action } = selection;
		const at = Math.floor(Date.now() / MINUTE) * MINUTE;
		if (
			!(
				response.ok &&
				(action === "vm_rebuild"
					? response.status === 202
					: await hasAssignment(response))
			)
		) {
			return;
		}
		// This fixed public asset is generated with the YAML routes. No user
		// headers, query parameters, YAML, identity or deployment ID cross here.
		const index = await fetch(CATALOG, {
			redirect: "error",
			signal: AbortSignal.timeout(5000),
		});
		if (!index.ok) {
			return;
		}
		const catalog = await index.json<Record<string, Entry>>();
		if (!Object.hasOwn(catalog, key)) {
			return;
		}
		const { recipe, model, engine, label, testedAt } = catalog[key];
		await queue.send({
			v: 1,
			kind: "cloud_init_count",
			at,
			delivery: crypto.randomUUID(),
			action,
			file,
			recipe,
			model,
			engine,
			label,
			testedAt,
		});
	} catch {
		// Never fail an accepted VM operation if catalog lookup or delivery fails.
	}
}
