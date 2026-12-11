export const REPOSITORY = "hotaisle/hotaisle-console";
export const PR_URL =
	/^https:\/\/github\.com\/hotaisle\/hotaisle-console\/pull\/[1-9]\d*$/u;

const SQUASH_PR = / \(#(?<number>[1-9]\d*)\)$/u;
const MERGE_PR = /^Merge pull request #(?<number>[1-9]\d*) from /u;
const PR_TRAILER = /^Pull-Request: (?<url>\S+)$/mu;

export function commitPullRequestURL(message: string) {
	const [subject] = message.split("\n", 1);
	const number =
		SQUASH_PR.exec(subject)?.groups?.number ??
		MERGE_PR.exec(subject)?.groups?.number;
	if (number) {
		return `https://github.com/${REPOSITORY}/pull/${number}`;
	}
	const trailer = PR_TRAILER.exec(message)?.groups?.url;
	return trailer && PR_URL.test(trailer) ? trailer : undefined;
}
