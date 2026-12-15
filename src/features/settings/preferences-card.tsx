"use client";

import { useId, useState } from "react";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/states";
import {
  getErrorMessage,
  PREFERENCE_CHANNELS,
  PREFERENCE_EVENTS,
  type NotificationPreferences,
  type PreferenceChannel,
  type PreferenceEvent,
  type UpdateNotificationPreferencesDto,
} from "@/lib/api";
import { mergePreferences, usePreferences, useSavePreferences } from "./queries";
import { SettingsCard, SettingsSkeleton } from "./settings-card";

const CHANNELS: Record<PreferenceChannel, { label: string; note?: string }> = {
  email: { label: "Email" },
  sms: { label: "SMS", note: "We don't send SMS yet. We'll use your choice when we do." },
  push: { label: "Push", note: "We don't send push notifications yet. We'll use your choice when we do." },
};
const EVENTS: Record<PreferenceEvent, string> = {
  salaryReceived: "Salary received",
  splitCompleted: "Split Run completed",
  transferUpdates: "Transfer updates",
  accountUpdates: "Account updates",
};

export function PreferencesCard() {
  const preferences = usePreferences();
  return (
    <SettingsCard title="Notification preferences" description="Choose what we tell you about. We always send security and legal notices.">
      {preferences.isPending ? (
        <SettingsSkeleton label="Loading your notification preferences…" />
      ) : preferences.data ? (
        <PreferencesForm saved={preferences.data} />
      ) : (
        <ErrorState title="We couldn't load your notification preferences" error={preferences.error} onRetry={() => void preferences.refetch()} retrying={preferences.isRefetching} />
      )}
    </SettingsCard>
  );
}

function PreferencesForm({ saved }: { saved: NotificationPreferences }) {
  const id = useId();
  const save = useSavePreferences();
  const [edits, setEdits] = useState<UpdateNotificationPreferencesDto>({});
  const [nothingToSave, setNothingToSave] = useState(false);
  const shown = mergePreferences(saved, edits);

  /** Only what differs from the saved choices. */
  const changes: UpdateNotificationPreferencesDto = {};
  for (const channel of PREFERENCE_CHANNELS) {
    for (const event of PREFERENCE_EVENTS) {
      const value = edits[channel]?.[event];
      if (value !== undefined && value !== saved[channel][event]) changes[channel] = { ...changes[channel], [event]: value };
    }
  }
  const unchanged = Object.keys(changes).length === 0;

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (save.isPending) return;
        setNothingToSave(unchanged);
        if (unchanged) return;
        save.mutate(changes, { onSuccess: () => setEdits({}) });
      }}
    >
      {PREFERENCE_CHANNELS.map((channel) => {
        const { label, note } = CHANNELS[channel];
        return (
          <fieldset key={channel} disabled={save.isPending} aria-describedby={note ? `${id}-${channel}` : undefined} className="flex min-w-0 flex-col">
            <legend className="text-sm font-semibold text-fg">{label}</legend>
            {note && <p id={`${id}-${channel}`} className="text-sm text-fg-secondary">{note}</p>}
            <div className="grid sm:grid-cols-2">
              {PREFERENCE_EVENTS.map((event) => (
                <label key={event} className="flex min-h-(--target-touch) items-center gap-3 text-sm text-fg">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-(--color-action-primary)"
                    checked={shown[channel][event] ?? false}
                    onChange={(change) => {
                      const { checked } = change.target;
                      save.reset();
                      setNothingToSave(false);
                      setEdits((current) => ({ ...current, [channel]: { ...current[channel], [event]: checked } }));
                    }}
                  />
                  <span>
                    {EVENTS[event]}
                    {shown[channel][event] === null && <span className="text-fg-secondary"> (Not set)</span>}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
      {/* Before the messages, so the focused button stays where it is when one appears. */}
      <Button type="submit" loading={save.isPending} loadingLabel="Saving…" className="self-start">
        Save preferences
      </Button>
      {nothingToSave && !save.isSuccess && <Banner tone="info" role="status" title="Nothing to save yet">Change a choice first.</Banner>}
      {save.isSuccess && <Banner tone="success" role="status" title="Notification preferences saved" />}
      {save.isError && (
        <Banner tone="danger" role="alert" title="We couldn't save your notification preferences">{getErrorMessage(save.error)}</Banner>
      )}
    </form>
  );
}
