import type { Metadata } from "next";
import { SplitRunDetailPage } from "@/features/split-rules/runs";

export const metadata: Metadata = { title: "Split Run details" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SplitRunDetailPage id={id} />;
}
