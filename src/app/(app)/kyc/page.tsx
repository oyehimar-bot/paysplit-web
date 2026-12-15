import type { Metadata } from "next";
import { KycFlow } from "@/features/kyc/kyc-flow";

export const metadata: Metadata = { title: "Verify your identity" };

export default function Page() {
  return <KycFlow />;
}
