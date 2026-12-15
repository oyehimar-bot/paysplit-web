"use client";

import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { exportTransactions, getTransaction, getTransactions, transactionQuery, type TransactionFilters } from "@/lib/api";

export const TRANSACTIONS_PAGE_SIZE = 20;

export const useTransactions = (filters: TransactionFilters, page: number) => {
  const paging = { page, limit: TRANSACTIONS_PAGE_SIZE };
  return useQuery({
    queryKey: ["transactions", "list", transactionQuery(filters, paging)] as const,
    queryFn: ({ signal }) => getTransactions(filters, paging, signal),
    placeholderData: keepPreviousData,
  });
};

export const useTransaction = (id: string) =>
  useQuery({ queryKey: ["transactions", "detail", id] as const, queryFn: ({ signal }) => getTransaction(id, signal) });

/** The file holds names and amounts: drop it from memory as soon as it is saved. */
export const useExportTransactions = () => useMutation({ mutationFn: exportTransactions, gcTime: 0 });
