import type { SSHHostKeys } from "../src/lib/ssh-host-keys";

// Synthetic public keys only. No connections to the preview machine addresses.
export function previewHostKeys(now: number): SSHHostKeys {
	return {
		host_keys: [
			{
				fingerprint: "SHA256:LOs1dsiRiyAbyOEjsd+ZYl6BuWmoMhUxmvam+1ToGrI",
				public_key:
					"AAAAC3NzaC1lZDI1NTE5AAAAIB2V3kqR81psKMwEUTKz6Y8rCVMHTlD7xJME9H7Jtrnn",
				type: "ssh-ed25519",
			},
			{
				fingerprint: "SHA256:Fhu1hIZy3/URf+ZZsSpWZTvjvpw+yCh5HXx4bptQVbI",
				public_key:
					"AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBKAZsyR817L6s652oPXn+hs3mOxAV4Khn3RDTD1oKBxyNWEPVF/3k4w9ZCpuZvyLdLLnFX2biFYoTC1bQ8HMLhY=",
				type: "ecdsa-sha2-nistp256",
			},
		],
		observed_at: new Date(now).toISOString(),
	};
}
