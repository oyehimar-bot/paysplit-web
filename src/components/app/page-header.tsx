import Link from "next/link";
import type { ReactNode } from "react";

/** Plain page title row for in-app pages (the dashboard uses its own hero). */
export function PageHeader({ title, description, action, breadcrumb = false }: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  /** Adds "Dashboard / <title>" under the title, as in Figma. */
  breadcrumb?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-fg sm:text-3xl">{title}</h1>
        {breadcrumb && (
          <nav aria-label="Breadcrumb">
            <ol className="flex flex-wrap items-center gap-2 text-sm">
              <li><Link href="/dashboard" className="inline-flex min-h-6 items-center">Dashboard</Link></li>
              <li aria-hidden="true" className="text-fg-muted">/</li>
              <li><span aria-current="page" className="text-fg-secondary">{title}</span></li>
            </ol>
          </nav>
        )}
        {description && <p className="text-sm text-fg-secondary">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function PageContainer({ children, narrow = false }: { children: ReactNode; narrow?: boolean }) {
  return (
    <div
      className={
        narrow
          ? "mx-auto flex w-full max-w-(--layout-content-narrow) flex-col gap-6 px-4 py-8 sm:px-6"
          : "mx-auto flex w-full max-w-(--layout-content-max) flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8"
      }
    >
      {children}
    </div>
  );
}
