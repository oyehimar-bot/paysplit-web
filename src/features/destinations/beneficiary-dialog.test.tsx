import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { mockApi, renderWithProviders } from "@/test/utils";
import { BeneficiaryDialog } from "./beneficiary-dialog";

describe("BeneficiaryDialog", () => {
  it("resolves only after the tenth NUBAN digit and omits accountName from create", async () => {
    const categoryId = "1bfbd459-e6ff-4907-aaf2-5472b99cbd9d";
    const { calls } = mockApi({
      "GET /banks": { status: 200, body: [{ code: "058", name: "GTBank" }] },
      "GET /categories": { status: 200, body: [{ id: categoryId, name: "Savings", slug: "savings" }] },
      "POST /beneficiaries/resolve": {
        status: 200,
        body: { bankCode: "058", accountNumber: "0123456789", accountName: "Ada Dabbs" },
      },
      "POST /beneficiaries": {
        status: 201,
        body: { id: "b1", bankCode: "058", accountNumber: "0123456789", accountName: "Ada Dabbs", status: "active" },
      },
    });
    const user = userEvent.setup();
    renderWithProviders(<BeneficiaryDialog open onOpenChange={() => undefined} />);

    await screen.findByRole("option", { name: "GTBank" });
    await user.selectOptions(screen.getByLabelText("Bank"), "058");
    await user.type(screen.getByLabelText("10-digit account number"), "012345678");
    expect(calls.filter((call) => call.path === "/beneficiaries/resolve")).toHaveLength(0);
    await user.type(screen.getByLabelText("10-digit account number"), "9");
    expect(await screen.findByText("Ada Dabbs")).toBeInTheDocument();

    await screen.findByRole("option", { name: "Savings" });
    await user.selectOptions(screen.getByLabelText("Category"), categoryId);
    await user.click(screen.getByRole("button", { name: /^Save$/ }));
    await waitFor(() => expect(calls.some((call) => call.path === "/beneficiaries" && call.method === "POST")).toBe(true));
    const createCall = calls.find((call) => call.path === "/beneficiaries" && call.method === "POST");
    expect(createCall?.body).toEqual({ bankCode: "058", accountNumber: "0123456789", categoryId });
    expect(createCall?.body).not.toHaveProperty("accountName");
  });
});
