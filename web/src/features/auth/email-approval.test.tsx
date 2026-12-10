import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithQuery } from "../../../test/render";
import { api } from "../../lib/api";
import { EmailApproval } from "./email-approval";

const CODE_MATCH_INSTRUCTION = /only approve .* if the code matches/iu;

describe("email approval matching code", () => {
	it("shows the exact comparison code with instructions before approval", async () => {
		vi.spyOn(api, "emailWait").mockResolvedValue({ done: false });
		renderWithQuery(
			<EmailApproval
				email="fixture@example.test"
				onApprovalError={vi.fn()}
				onConnected={vi.fn()}
				requestCode="Q9W1-DFWF"
			/>
		);
		expect(screen.getByText("Q9W1-DFWF")).toBeVisible();
		expect(
			screen.getByRole("region", { name: "Sign-in code" })
		).toHaveTextContent("Q9W1-DFWF");
		expect(screen.getByText(CODE_MATCH_INSTRUCTION)).toBeVisible();
		expect(await screen.findByRole("status")).toHaveTextContent(
			"Waiting for your approval"
		);
	});
});
