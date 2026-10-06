import type { ReactNode } from "react";
import { signOut } from "@/lib/auth/actions";
import { APP_NAME, APP_SUBTITLE } from "@/lib/constants";

export function AuthPanel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="grid min-h-full lg:grid-cols-[22rem_1fr]">
      <section className="flex flex-col justify-between bg-[#0c2340] px-8 py-10 text-white">
        <div>
          <p className="text-lg font-semibold tracking-tight">{APP_NAME}</p>
          <p className="mt-2 text-sm text-slate-300">{APP_SUBTITLE}</p>
        </div>
        <p className="text-xs text-slate-400">
          Development sign-in for authorized staff. No public registration.
        </p>
      </section>
      <section className="flex items-center justify-center bg-[#eef2f6] px-6 py-12">
        <div className="w-full max-w-md rounded-lg bg-white px-6 py-8 shadow-sm ring-1 ring-slate-200">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            {title}
          </h1>
          <div className="mt-6">{children}</div>
        </div>
      </section>
    </main>
  );
}

export function SignOutForm({ label = "Sign out" }: { label?: string }) {
  return (
    <form action={signOut}>
      <button
        type="submit"
        className="text-sm font-medium text-[#0c2340] underline-offset-2 hover:underline"
      >
        {label}
      </button>
    </form>
  );
}
