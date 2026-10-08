"use server";

import { redirect } from "next/navigation";
import { getSupabasePublicEnv } from "@/lib/env";
import { safeNextPath } from "@/lib/auth/paths";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type SignInState = {
  error: string | null;
};

export async function signIn(
  _state: SignInState,
  formData: FormData,
): Promise<SignInState> {
  const env = getSupabasePublicEnv();
  if (!env.ok) {
    return { error: env.message };
  }

  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const nextPath = safeNextPath(String(formData.get("next") ?? ""));

  if (!email || !password) {
    return { error: "Enter your email and password." };
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    return { error: "The email or password is incorrect." };
  }

  redirect(nextPath);
}

export async function signOut() {
  const env = getSupabasePublicEnv();
  if (env.ok) {
    const supabase = await createServerSupabaseClient();
    await supabase.auth.signOut();
  }

  redirect("/login");
}
