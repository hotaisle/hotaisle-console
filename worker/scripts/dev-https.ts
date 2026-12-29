import { execFileSync } from "node:child_process";
import { mkdtempDisposableSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function devHttps() {
	using directory = mkdtempDisposableSync(join(tmpdir(), "console-https-"));
	const cert = join(directory.path, "cert.pem");
	const key = join(directory.path, "key.pem");
	try {
		execFileSync("mkcert", [
			"-ecdsa",
			"-cert-file",
			cert,
			"-key-file",
			key,
			"localhost",
			"preview.localhost",
		]);
	} catch (cause) {
		throw new Error(
			"Local HTTPS requires mkcert. Install it and run `mkcert -install` once before starting development.",
			{ cause }
		);
	}
	return { cert: readFileSync(cert), key: readFileSync(key) };
}
