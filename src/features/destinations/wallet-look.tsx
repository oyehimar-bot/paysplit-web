import type { ComponentType, SVGProps } from "react";
import { ActivityIcon, HomeIcon, PiggyBankIcon, PlaneIcon, TrendingUpIcon, WalletIcon } from "@/components/ui/icons";
import type { WalletAccentColor } from "@/lib/api";

export const WALLET_TONE: Record<WalletAccentColor, { subtle: string; solid: string; text: string }> = {
  green: { subtle: "bg-(--color-wallet-green-subtle)", solid: "bg-(--color-wallet-green-solid)", text: "text-(--color-wallet-green-text)" },
  orange: { subtle: "bg-(--color-wallet-orange-subtle)", solid: "bg-(--color-wallet-orange-solid)", text: "text-(--color-wallet-orange-text)" },
  purple: { subtle: "bg-(--color-wallet-purple-subtle)", solid: "bg-(--color-wallet-purple-solid)", text: "text-(--color-wallet-purple-text)" },
  blue: { subtle: "bg-(--color-wallet-blue-subtle)", solid: "bg-(--color-wallet-blue-solid)", text: "text-(--color-wallet-blue-text)" },
  red: { subtle: "bg-(--color-wallet-red-subtle)", solid: "bg-(--color-wallet-red-solid)", text: "text-(--color-wallet-red-text)" },
  yellow: { subtle: "bg-(--color-wallet-yellow-subtle)", solid: "bg-(--color-wallet-yellow-solid)", text: "text-(--color-wallet-yellow-text)" },
  teal: { subtle: "bg-(--color-wallet-teal-subtle)", solid: "bg-(--color-wallet-teal-solid)", text: "text-(--color-wallet-teal-text)" },
  pink: { subtle: "bg-(--color-wallet-pink-subtle)", solid: "bg-(--color-wallet-pink-solid)", text: "text-(--color-wallet-pink-text)" },
};

const ICONS: [RegExp, string, ComponentType<SVGProps<SVGSVGElement>>][] = [
  [/emergenc/i, "emergency", ActivityIcon],
  [/vacation|travel|trip/i, "vacation", PlaneIcon],
  [/invest/i, "investment", TrendingUpIcon],
  [/rent|hous/i, "housing", HomeIcon],
  [/sav/i, "savings", PiggyBankIcon],
];

/** One icon per category; a category we don't know gets the plain Wallet icon. */
export function CategoryIcon({ category, ...props }: SVGProps<SVGSVGElement> & { category: string | null }) {
  const [, name, Icon] = ICONS.find(([pattern]) => category !== null && pattern.test(category)) ?? [null, "wallet", WalletIcon];
  return <Icon data-category-icon={name} aria-hidden="true" {...props} />;
}
