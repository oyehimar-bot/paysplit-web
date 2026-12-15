"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

/**
 * Hand-off between auth screens (in memory only, never persisted).
 * Login uses it to send a Customer with ACCOUNT_SETUP_INCOMPLETE straight to
 * the email-verification step of signup.
 */
export interface PendingVerification {
  email: string;
  reason: "signup" | "setup-incomplete";
  resendAvailableInSeconds: number | null;
  /** "Remember me" from the login form, kept for the session signup starts. */
  rememberMe?: boolean;
}

interface AuthFlowValue {
  pendingVerification: PendingVerification | null;
  setPendingVerification: (value: PendingVerification | null) => void;
}

const AuthFlowContext = createContext<AuthFlowValue | null>(null);

export function AuthFlowProvider({
  children,
  initialPendingVerification = null,
}: {
  children: ReactNode;
  initialPendingVerification?: PendingVerification | null;
}) {
  const [pendingVerification, setPendingVerification] = useState(initialPendingVerification);
  const value = useMemo(() => ({ pendingVerification, setPendingVerification }), [pendingVerification]);
  return <AuthFlowContext.Provider value={value}>{children}</AuthFlowContext.Provider>;
}

export function useAuthFlow(): AuthFlowValue {
  const value = useContext(AuthFlowContext);
  if (!value) throw new Error("useAuthFlow must be used inside <AuthFlowProvider>");
  return value;
}
