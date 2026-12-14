"use client";

import { useActionState } from "react";
import { resendVerification } from "@/actions/auth";
import { initialState } from "@/actions/types";
import { Notice } from "../ui";
import { SubmitButton } from "./SubmitButton";

export function ResendVerification({ email }: { email: string }) {
  const [state, action] = useActionState(resendVerification, initialState);
  return (
    <form action={action} className="flex flex-col gap-3">
      <Notice>
        Please confirm your email address ({email}) using the link we sent you. Bookings you made before creating your account will appear here once it&apos;s confirmed.
      </Notice>
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.ok && state.message && <Notice tone="success">{state.message}</Notice>}
      <div><SubmitButton className="btn-outline btn-sm">Send the link again</SubmitButton></div>
    </form>
  );
}
