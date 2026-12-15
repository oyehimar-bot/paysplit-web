import { Suspense } from "react";
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ArrivalFocus } from "@/components/app/arrival-focus";
import { Providers } from "./providers";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "PaySplit", template: "%s · PaySplit" },
  description: "Split your salary automatically into Wallets and Beneficiaries.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <Suspense>
          <ArrivalFocus />
        </Suspense>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
