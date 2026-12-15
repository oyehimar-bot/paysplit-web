"use client";

import Link from "next/link";
import { PageContainer } from "@/components/app/page-header";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";

/**
 * An unexpected value must not blank all of /split-rules. Nothing
 * from the error is shown or logged here, so no response data can leak.
 */
export default function SplitRulesError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <PageContainer narrow>
      <h1 className="text-2xl font-semibold text-fg sm:text-3xl">Split Rules</h1>
      <Banner
        tone="danger"
        role="alert"
        title="We couldn't show your Split Rules"
        action={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => retry()}>Try again</Button>
            <Button size="sm" variant="ghost" asChild><Link href="/dashboard">Go to dashboard</Link></Button>
          </div>
        }
      >
        Something in your Split Rules couldn&apos;t be displayed. Your money and Split Rules are not affected.
      </Banner>
    </PageContainer>
  );
}
