import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { AuthPanel, SignOutForm } from "@/components/auth/auth-panel";
import { AppShell } from "@/components/layout/app-shell";
import { getOperatorContext } from "@/lib/auth/membership";
import { getSupabasePublicEnv, usesLocalDevelopmentDatabase } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function AuthenticatedLayout({
  children,
}: {
  children: ReactNode;
}) {
  const env = getSupabasePublicEnv();
  if (!env.ok) {
    redirect("/login");
  }

  const lookup = await getOperatorContext();

  if (lookup.status === "unauthenticated") {
    redirect("/login");
  }

  if (lookup.status === "no-membership") {
    return (
      <AuthPanel title="No active membership">
        <p className="text-sm leading-6 text-slate-600">
          This account is signed in, but it does not have an active organization
          membership. Operational screens stay unavailable.
        </p>
        <div className="mt-6">
          <SignOutForm />
        </div>
      </AuthPanel>
    );
  }

  if (lookup.status !== "ok") {
    return (
      <AuthPanel title="Membership could not be verified">
        <p className="text-sm leading-6 text-slate-600">
          ShiftMesh Auth could not confirm an active organization membership.
          Sign out and try again.
        </p>
        <div className="mt-6">
          <SignOutForm />
        </div>
      </AuthPanel>
    );
  }

  return (
    <AppShell
      displayName={lookup.operator.displayName}
      roleLabel={lookup.operator.roleLabel}
      organizationName={lookup.operator.organizationDisplayName}
      localDevelopment={usesLocalDevelopmentDatabase()}
    >
      {children}
    </AppShell>
  );
}
