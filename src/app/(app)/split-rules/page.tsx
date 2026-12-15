import type { Metadata } from "next";
import { SplitRulesPage } from "@/features/split-rules/split-rules-page";

export const metadata: Metadata = { title: "Split Rules" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { destinationId } = await searchParams;
  return <SplitRulesPage destinationId={typeof destinationId === "string" && destinationId ? destinationId : undefined} />;
}
