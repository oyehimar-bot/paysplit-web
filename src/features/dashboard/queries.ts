"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getCashFlow,
  getDashboardSummary,
  getIncome,
  getRecentTransactions,
  getSetupProgress,
  putIncome,
  type CashFlowRange,
  type TransactionFilters,
  type UpsertIncomeDto,
} from "@/lib/api";

export const dashboardKeys = {
  summary: ["dashboard", "summary"] as const,
  cashFlow: ({ from, to }: CashFlowRange) => ["dashboard", "cash-flow", from, to] as const,
  setup: ["setup", "progress"] as const,
  income: ["setup", "income"] as const,
  recent: (type: string, search: string) => ["transactions", "recent", type, search] as const,
};

export const useDashboardSummary = () =>
  useQuery({ queryKey: dashboardKeys.summary, queryFn: ({ signal }) => getDashboardSummary(signal) });

export const useCashFlow = (range: CashFlowRange) =>
  useQuery({ queryKey: dashboardKeys.cashFlow(range), queryFn: ({ signal }) => getCashFlow(range, signal), placeholderData: keepPreviousData });

export const useSetupProgress = () =>
  useQuery({ queryKey: dashboardKeys.setup, queryFn: ({ signal }) => getSetupProgress(signal) });

export const useRecentTransactions = ({ type, search }: Pick<TransactionFilters, "type" | "search">) =>
  useQuery({
    queryKey: dashboardKeys.recent(type, search),
    queryFn: ({ signal }) => getRecentTransactions({ type, search }, signal),
    placeholderData: keepPreviousData,
  });

export const useIncome = () =>
  useQuery({ queryKey: dashboardKeys.income, queryFn: ({ signal }) => getIncome(signal) });

export function useSaveIncome() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: UpsertIncomeDto) => putIncome(dto),
    onSuccess: (income) => {
      queryClient.setQueryData(dashboardKeys.income, income);
      void queryClient.invalidateQueries({ queryKey: dashboardKeys.setup });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}
