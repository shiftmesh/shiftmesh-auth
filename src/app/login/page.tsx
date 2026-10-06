import { redirect } from "next/navigation";
import { AuthPanel, SignOutForm } from "@/components/auth/auth-panel";
import { LoginForm } from "@/components/auth/login-form";
import { getOperatorContext } from "@/lib/auth/membership";
import { safeNextPath } from "@/lib/auth/paths";
import { getSupabasePublicEnv } from "@/lib/env";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const nextPath = safeNextPath(params.next);
  const env = getSupabasePublicEnv();

  if (!env.ok) {
    return (
      <AuthPanel title="Sign in">
        <p className="text-sm leading-6 text-slate-600">{env.message}</p>
      </AuthPanel>
    );
  }

  const lookup = await getOperatorContext();

  if (lookup.status === "ok") {
    redirect(nextPath);
  }

  if (lookup.status === "no-membership") {
    return (
      <AuthPanel title="No active membership">
        <p className="text-sm leading-6 text-slate-600">
          This account is signed in, but it does not have an active organization
          membership. Operational screens stay unavailable until an administrator
          membership exists.
        </p>
        <div className="mt-6">
          <SignOutForm />
        </div>
      </AuthPanel>
    );
  }

  if (lookup.status === "error") {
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
    <AuthPanel title="Sign in">
      <p className="mb-6 text-sm leading-6 text-slate-600">
        Use the email and password for your ShiftMesh Auth development account.
      </p>
      <LoginForm nextPath={nextPath} />
    </AuthPanel>
  );
}
