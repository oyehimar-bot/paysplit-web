import type { Metadata } from "next";
import { Suspense } from "react";
import { TransactionsFallback, TransactionsPage } from "@/features/transactions/transactions-page";

export const metadata: Metadata = { title: "Transactions" };

export default function Page() {
  // The filters read the address bar, so this part renders on the client.
  return (
    <Suspense fallback={<TransactionsFallback />}>
      <TransactionsPage />
    </Suspense>
  );
}
