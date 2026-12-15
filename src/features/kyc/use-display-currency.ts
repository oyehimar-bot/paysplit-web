"use client";

import { CURRENCY_PENDING, resolveDisplayCurrency } from "@/lib/money";
import { useKycCountries, useKycStatus, useSalaryAccount } from "./queries";

/**
 * Keep every balance and amount input on the Customer's own currency. While the
 * source that decides it is still loading this is CURRENCY_PENDING, so a GHS or
 * GBP Customer never sees a naira sign first.
 */
export function useDisplayCurrency(): string {
  const account = useSalaryAccount();
  const kyc = useKycStatus();
  const countries = useKycCountries();
  const countryCode = kyc.data?.countryCode;
  if (!account.data?.currency && (account.isPending || kyc.isPending || (countryCode && countries.isPending))) return CURRENCY_PENDING;
  const country = countries.data?.find((item) => item.code === countryCode);
  return resolveDisplayCurrency({ salaryAccountCurrency: account.data?.currency, kycCountryCurrency: country?.currency });
}
