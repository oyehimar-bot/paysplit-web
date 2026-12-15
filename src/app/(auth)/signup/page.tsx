import type { Metadata } from "next";
import { RedirectIfSignedIn } from "@/features/auth/redirect-if-signed-in";
import { SignupFlow } from "@/features/auth/signup-flow";

export const metadata: Metadata = { title: "Create an account" };

export default function SignupPage() {
  return (
    <>
      <RedirectIfSignedIn />
      <SignupFlow />
    </>
  );
}
