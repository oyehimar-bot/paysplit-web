import {
  ArrowLeftRightIcon,
  HomeIcon,
  SplitIcon,
  TargetIcon,
} from "@/components/ui/icons";

/** The same 4 destinations on desktop and mobile. */
export const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", Icon: HomeIcon },
  { href: "/transactions", label: "Transactions", Icon: ArrowLeftRightIcon },
  { href: "/destination", label: "Destination", Icon: TargetIcon },
  { href: "/split-rules", label: "Split Rules", Icon: SplitIcon },
] as const;

export function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}
