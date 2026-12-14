import type { Metadata } from "next";
import { LoginForm } from "@/components/forms/AuthForms";
import { googleEnabled } from "@/lib/google";

const ERRORS: Record<string, string> = {
  google: "We couldn't sign you in with Google. Please try again, or use your email and password.",
  "google-cancelled": "Google sign-in was cancelled.",
  "google-off": "Google sign-in isn't available yet. Please use your email and password.",
};

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  return (
    <section className="bg-ivory py-16 sm:py-24">
      <div className="container-x max-w-md">
        <div className="rounded-3xl bg-white p-8 shadow-sm sm:p-10">
          <h1 className="mb-2 text-3xl">Welcome back</h1>
          <p className="mb-8 text-muted">Sign in to see your bookings and courses.</p>
          <LoginForm next={next} google={googleEnabled()} notice={error ? ERRORS[error] : undefined} />
        </div>
      </div>
    </section>
  );
}
