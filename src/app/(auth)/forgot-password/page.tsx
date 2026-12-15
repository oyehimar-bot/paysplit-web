import type { Metadata } from "next";
import { ForgotPasswordFlow } from "@/features/auth/forgot-password-flow";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPasswordPage() {
  return <ForgotPasswordFlow />;
}
