import type { Metadata } from "next";
import { RedirectIfSignedIn } from "@/features/auth/redirect-if-signed-in";
import { LoginForm } from "@/features/auth/login-form";

export const metadata: Metadata = { title: "Log in" };

export default function LoginPage() {
  return (
    <>
      <RedirectIfSignedIn />
      <LoginForm />
    </>
  );
}
