"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { kycKeys } from "@/features/kyc/queries";
import {
  deleteProfileImage,
  getNotificationPreferences,
  getProfile,
  isApiError,
  patchMe,
  PREFERENCE_CHANNELS,
  putNotificationPreferences,
  putProfileImage,
  type NotificationPreferences,
  type Profile,
  type UpdateNotificationPreferencesDto,
} from "@/lib/api";
import { meQueryKey } from "@/lib/auth/queries";

const profileKey = ["profile"] as const;
const preferencesKey = ["notification-preferences"] as const;

export const useProfile = () => useQuery({ queryKey: profileKey, queryFn: ({ signal }) => getProfile(signal) });

export function useSaveProfile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: patchMe,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: profileKey });
      void client.invalidateQueries({ queryKey: meQueryKey });
    },
    onError: (error) => {
      // KYC was approved since this page loaded: catch up.
      if (isApiError(error) && error.code === "NAME_LOCKED") {
        void client.invalidateQueries({ queryKey: profileKey });
        void client.invalidateQueries({ queryKey: kycKeys.status });
      }
    },
  });
}

export function useSaveProfileImage() {
  const client = useQueryClient();
  return useMutation({ mutationFn: putProfileImage, onSettled: () => client.invalidateQueries({ queryKey: profileKey }) });
}

export function useRemoveProfileImage() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: deleteProfileImage,
    onSuccess: () => client.setQueryData<Profile>(profileKey, (profile) => profile && { ...profile, profileImageUrl: null }),
    onSettled: () => client.invalidateQueries({ queryKey: profileKey }),
  });
}

export const usePreferences = () =>
  useQuery({ queryKey: preferencesKey, queryFn: ({ signal }) => getNotificationPreferences(signal) });

export function mergePreferences(saved: NotificationPreferences, changes: UpdateNotificationPreferencesDto): NotificationPreferences {
  return Object.fromEntries(
    PREFERENCE_CHANNELS.map((channel) => [channel, { ...saved[channel], ...changes[channel] }]),
  ) as NotificationPreferences;
}

export function useSavePreferences() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: putNotificationPreferences,
    onSuccess: (_answer, changes) => {
      client.setQueryData<NotificationPreferences>(preferencesKey, (saved) => saved && mergePreferences(saved, changes));
      void client.invalidateQueries({ queryKey: preferencesKey });
    },
  });
}
