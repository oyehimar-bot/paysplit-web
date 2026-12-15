import { Button } from "./button";

/** Newer / Older paging for lists sorted newest first. Renders nothing for a single page. */
export function Pager({
  label,
  page,
  pageSize,
  total,
  count,
  busy,
  onChange,
}: {
  label: string;
  page: number;
  pageSize: number;
  /** null when the API sent no total: a full page then means there may be more. */
  total: number | null;
  count: number;
  busy?: boolean;
  onChange: (page: number) => void;
}) {
  const hasOlder = total !== null ? page * pageSize < total : count === pageSize;
  if (page === 1 && !hasOlder) return null;
  const pages = total !== null ? Math.max(page, Math.ceil(total / pageSize)) : null;
  return (
    <nav aria-label={label} className="flex items-center justify-between gap-3">
      <Button variant="secondary" size="sm" disabled={page === 1} onClick={() => onChange(page - 1)}>Newer</Button>
      <span className="text-sm text-fg-secondary">Page {page}{pages ? ` of ${pages}` : ""}</span>
      <Button variant="secondary" size="sm" disabled={!hasOlder || busy} onClick={() => onChange(page + 1)}>Older</Button>
    </nav>
  );
}
