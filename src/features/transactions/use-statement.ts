"use client";

import { useToast } from "@/components/ui/toast";
import type { TransactionFilters } from "@/lib/api";
import { downloadCsv } from "@/lib/download";
import { useExportTransactions } from "./queries";

function statementName({ from, to }: TransactionFilters) {
  const range = from && to ? `-${from}-to-${to}` : from ? `-from-${from}` : to ? `-to-${to}` : "";
  return `paysplit-statement${range}.csv`;
}

/** Fetches the CSV for these filters and saves it. Used by Transactions and the dashboard. */
export function useStatement(onError?: (error: Error) => void) {
  const toast = useToast();
  const statement = useExportTransactions();
  const download = (filters: TransactionFilters) =>
    statement.mutate(filters, {
      onSuccess: (csv) => {
        downloadCsv(csv, statementName(filters));
        toast.show("Statement downloaded.");
      },
      onError,
    });
  return { download, isPending: statement.isPending, isError: statement.isError, error: statement.error };
}
