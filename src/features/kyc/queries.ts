"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { getKycCountries, getKycStatus, getSalaryAccount } from "@/lib/api";

export const kycKeys = {
  status: ["kyc", "status"] as const,
  countries: ["kyc", "countries"] as const,
  salaryAccount: ["salary-account"] as const,
};

/** After about 5 minutes of 15 s polls, slow down to once a minute. */
const FAST_POLLS = 20;

export const useKycStatus = () =>
  useQuery({ queryKey: kycKeys.status, queryFn: ({ signal }) => getKycStatus(signal) });

export const useKycCountries = () =>
  useQuery({ queryKey: kycKeys.countries, queryFn: ({ signal }) => getKycCountries(signal), staleTime: 60 * 60_000 });

/**
 * Polls while the account is being created at the provider. When the status
 * changes (e.g. pending → active), the dashboard summary and setup progress
 * are refreshed too, so the two balance sources agree.
 */
export function useSalaryAccount() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: kycKeys.salaryAccount,
    queryFn: ({ signal }) => getSalaryAccount(signal),
    refetchInterval: (q) =>
      q.state.data?.status === "pending" ? (q.state.dataUpdateCount > FAST_POLLS ? 60_000 : 15_000) : false,
  });
  const status = query.data?.status;
  const previous = useRef(status);
  useEffect(() => {
    if (previous.current !== undefined && status !== undefined && previous.current !== status) {
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["setup", "progress"] });
    }
    previous.current = status;
  }, [status, queryClient]);
  return query;
}
