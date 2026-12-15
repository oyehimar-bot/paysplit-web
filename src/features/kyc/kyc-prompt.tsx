"use client";

import Link from "next/link";
import { Banner } from "@/components/ui/banner";
import { buttonVariants } from "@/components/ui/button";
import { reasonCopy } from "@/lib/api";
import { useKycStatus } from "./queries";

/** The way out of a KYC_REQUIRED answer. */
export function VerifyIdentityLink() {
  return <Link href="/kyc" className="font-semibold underline">Verify your identity</Link>;
}

/** Action banner until KYC is approved. Silent while loading or on error (the Salary Account panel covers those). */
export function KycPrompt({ to = "get your Salary Account" }: { /** What verifying makes possible here. */ to?: string }) {
  const kyc = useKycStatus();
  if (!kyc.isSuccess) return null;
  const { status } = kyc.data;

  if (status === "approved") return null;
  if (status === "pending_review") {
    return (
      <Banner tone="pending" title="We're reviewing your identity">
        We&apos;ll let you know as soon as it&apos;s approved. Your Salary Account opens right after.
      </Banner>
    );
  }
  const rejected = status === "rejected";
  return (
    <Banner
      tone={rejected ? "danger" : "attention"}
      title={rejected ? "We couldn't verify your identity" : `Verify your identity to ${to}`}
      action={
        <Link href="/kyc" className={buttonVariants({ size: "sm" })}>
          {status === "not_started" ? "Start verification" : "Continue verification"}
        </Link>
      }
    >
      {reasonCopy(kyc.data.reason) ?? (rejected ? "Try again with a clear, well-lit photo of your ID." : "Three quick steps: your details, an ID and a selfie.")}
    </Banner>
  );
}
