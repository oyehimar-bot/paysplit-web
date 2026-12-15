import type { Metadata } from "next";
import { WalletDetailPage } from "@/features/destinations/destination-detail";

export const metadata: Metadata = { title: "Wallet details" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <WalletDetailPage id={id} />;
}
