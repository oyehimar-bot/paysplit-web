import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockApi, renderWithProviders } from "@/test/utils";
import AuthLayout from "./(auth)/layout";
import Home from "./page";

describe("Public pages", () => {
  it("offers Log in and Get Started once each, and calls no API", () => {
    const { calls } = mockApi({});
    renderWithProviders(<Home />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "Log in" })).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "Get Started" })).toHaveLength(1);
    expect(screen.queryByText(/API online/i)).not.toBeInTheDocument();
    expect(calls).toEqual([]);
  });

  it("keeps the landing page behind the card out of reach", () => {
    mockApi({});
    renderWithProviders(<AuthLayout><h1>Welcome back!</h1></AuthLayout>);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Welcome back!");
    expect(document.querySelectorAll("h1")).toHaveLength(1);
    const behind = document.querySelector("[inert]");
    expect(behind).toHaveAttribute("aria-hidden", "true");
    expect(behind?.textContent).not.toBe("");
  });
});
