import type { Metadata } from "next";
import { DestinationPage } from "@/features/destinations/destination-page";

export const metadata: Metadata = { title: "Destination" };

export default function Page() {
  return <DestinationPage />;
}
