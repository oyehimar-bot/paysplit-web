import { useId, type ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { LoadingLabel, Skeleton } from "@/components/ui/states";

export function SettingsCard({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <Card className="flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h2 id={id} className="text-lg font-semibold text-fg">{title}</h2>
          {description && <p className="text-sm text-fg-secondary">{description}</p>}
        </div>
        {children}
      </Card>
    </section>
  );
}

export function SettingsSkeleton({ label }: { label: string }) {
  return (
    <div aria-busy="true" className="flex flex-col gap-4">
      <LoadingLabel>{label}</LoadingLabel>
      {[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
    </div>
  );
}
