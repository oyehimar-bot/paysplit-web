import type { Metadata } from "next";
import { IncomeSetup } from "@/features/setup/income-form";

export const metadata: Metadata = { title: "Salary and Payday" };

export default function Page() {
  return <IncomeSetup />;
}
