import type { Metadata } from "next";
import { TransactionDetailPage } from "@/features/transactions/transaction-detail";

export const metadata: Metadata = { title: "Transaction details" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TransactionDetailPage id={id} />;
}
