"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createBeneficiary,
  createWallet,
  deleteBeneficiary,
  deleteWallet,
  getBanks,
  getAllBeneficiaries,
  getBeneficiary,
  getBeneficiaryTransactions,
  getCategories,
  getWallet,
  getWalletAccentColors,
  getWalletActivity,
  getWalletTransactions,
  getWallets,
  resolveBeneficiaryAccount,
  updateBeneficiary,
  updateWallet,
  type BeneficiaryFilters,
  type WalletActivityFilters,
} from "@/lib/api";

export const destinationKeys = {
  wallets: ["wallets"] as const,
  wallet: (id: string) => ["wallets", id] as const,
  walletActivity: (filters: WalletActivityFilters) => ["wallets", "activity", filters.direction ?? "all", filters.page ?? 1] as const,
  walletTransactions: (id: string, page = 1) => ["wallets", id, "transactions", page] as const,
  walletAccentColors: ["wallets", "accent-colors"] as const,
  beneficiaries: (status: BeneficiaryFilters["status"] = "all") => ["beneficiaries", status] as const,
  beneficiary: (id: string) => ["beneficiaries", id] as const,
  beneficiaryTransactions: (id: string, page = 1) => ["beneficiaries", id, "transactions", page] as const,
  banks: ["banks"] as const,
  categories: ["categories"] as const,
};

export const useWallets = () => useQuery({ queryKey: destinationKeys.wallets, queryFn: ({ signal }) => getWallets(signal) });
export const useWallet = (id: string) => useQuery({ queryKey: destinationKeys.wallet(id), queryFn: ({ signal }) => getWallet(id, signal), enabled: Boolean(id) });
export const useWalletActivity = (direction: WalletActivityFilters["direction"] = "all") =>
  useQuery({ queryKey: destinationKeys.walletActivity({ direction }), queryFn: ({ signal }) => getWalletActivity({ direction, page: 1, limit: 10 }, signal) });
export const useWalletTransactions = (id: string) =>
  useQuery({ queryKey: destinationKeys.walletTransactions(id), queryFn: ({ signal }) => getWalletTransactions(id, { page: 1, limit: 10 }, signal), enabled: Boolean(id) });
export const useWalletAccentColors = () =>
  useQuery({ queryKey: destinationKeys.walletAccentColors, queryFn: ({ signal }) => getWalletAccentColors(signal), staleTime: 24 * 60 * 60_000 });
export const useBanks = () => useQuery({ queryKey: destinationKeys.banks, queryFn: ({ signal }) => getBanks(signal), staleTime: 24 * 60 * 60_000 });
export const useBeneficiaries = (status: BeneficiaryFilters["status"] = "all") =>
  useQuery({ queryKey: destinationKeys.beneficiaries(status), queryFn: ({ signal }) => getAllBeneficiaries(status, signal) });
export const useBeneficiary = (id: string) => useQuery({ queryKey: destinationKeys.beneficiary(id), queryFn: ({ signal }) => getBeneficiary(id, signal), enabled: Boolean(id) });
export const useBeneficiaryTransactions = (id: string) =>
  useQuery({ queryKey: destinationKeys.beneficiaryTransactions(id), queryFn: ({ signal }) => getBeneficiaryTransactions(id, { page: 1, limit: 10 }, signal), enabled: Boolean(id) });
export const useCategories = () => useQuery({ queryKey: destinationKeys.categories, queryFn: ({ signal }) => getCategories(signal), staleTime: 60 * 60_000 });

function useInvalidateDestinations() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: ["wallets"] });
    void client.invalidateQueries({ queryKey: ["beneficiaries"] });
    void client.invalidateQueries({ queryKey: ["dashboard"] });
    void client.invalidateQueries({ queryKey: ["setup", "progress"] });
  };
}

export function useCreateWallet() {
  const invalidate = useInvalidateDestinations();
  return useMutation({ mutationFn: createWallet, onSuccess: invalidate });
}
export function useUpdateWallet() {
  const invalidate = useInvalidateDestinations();
  return useMutation({ mutationFn: ({ id, ...dto }: { id: string } & Parameters<typeof updateWallet>[1]) => updateWallet(id, dto), onSuccess: invalidate });
}
export function useDeleteWallet() {
  const invalidate = useInvalidateDestinations();
  return useMutation({ mutationFn: deleteWallet, onSuccess: invalidate });
}
/** Refresh both sides of a Move. Run on every outcome: a request without an answer may still have moved money. */
export function useInvalidateAfterMove() {
  const invalidate = useInvalidateDestinations();
  const client = useQueryClient();
  return () => {
    invalidate();
    // The money lands in the Salary Account, so its balance must refresh too.
    void client.invalidateQueries({ queryKey: ["salary-account"] });
    void client.invalidateQueries({ queryKey: ["transactions"] });
    void client.invalidateQueries({ queryKey: ["notifications"] });
  };
}
export function useCreateBeneficiary() {
  const invalidate = useInvalidateDestinations();
  // The request variables contain a raw account number; discard immediately.
  return useMutation({ mutationFn: createBeneficiary, onSuccess: invalidate, gcTime: 0 });
}
export function useUpdateBeneficiary() {
  const invalidate = useInvalidateDestinations();
  return useMutation({ mutationFn: ({ id, ...dto }: { id: string } & Parameters<typeof updateBeneficiary>[1]) => updateBeneficiary(id, dto), onSuccess: invalidate });
}
export function useDeleteBeneficiary() {
  const invalidate = useInvalidateDestinations();
  return useMutation({ mutationFn: deleteBeneficiary, onSuccess: invalidate });
}
export function useResolveBeneficiaryAccount() {
  // NUBAN + resolved name are PII; drop the mutation as soon as it is unobserved.
  return useMutation({ mutationFn: resolveBeneficiaryAccount, gcTime: 0 });
}
