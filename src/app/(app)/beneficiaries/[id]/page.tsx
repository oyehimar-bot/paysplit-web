import type { Metadata } from "next";
import { BeneficiaryDetailPage } from "@/features/destinations/destination-detail";

export const metadata: Metadata = { title: "Beneficiary details" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BeneficiaryDetailPage id={id} />;
}
