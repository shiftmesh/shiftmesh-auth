import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabasePublicEnv } from "@/lib/env";

function isLoginPath(pathname: string) {
  return pathname === "/login" || pathname.startsWith("/login/");
}

function copyAuthResponse(from: NextResponse, to: NextResponse) {
  from.cookies.getAll().forEach((cookie) => {
    to.cookies.set(cookie.name, cookie.value);
  });

  for (const header of ["cache-control", "expires", "pragma"]) {
    const value = from.headers.get(header);
    if (value) {
      to.headers.set(header, value);
    }
  }
}

/**
 * Refreshes the Supabase auth cookie and sends anonymous visitors to /login.
 * Identity comes from verified JWT claims (`sub`). App role is not read here.
 */
export async function updateSession(request: NextRequest) {
  const env = getSupabasePublicEnv();
  if (!env.ok) {
    if (isLoginPath(request.nextUrl.pathname)) {
      return NextResponse.next({ request });
    }

    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }

  let supabaseResponse = NextResponse.next({ request });
  const supabase = createServerClient(env.url, env.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          supabaseResponse.cookies.set(name, value, options);
        });
        Object.entries(headers).forEach(([key, value]) => {
          supabaseResponse.headers.set(key, value);
        });
      },
    },
  });

  let userId: string | undefined;
  try {
    const { data } = await supabase.auth.getClaims();
    userId = data?.claims?.sub;
  } catch {
    userId = undefined;
  }

  const pathname = request.nextUrl.pathname;

  if (!userId && !isLoginPath(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    const nextPath = `${pathname}${request.nextUrl.search}`;
    if (nextPath.startsWith("/") && !nextPath.startsWith("//")) {
      url.searchParams.set("next", nextPath);
    }
    const redirectResponse = NextResponse.redirect(url);
    copyAuthResponse(supabaseResponse, redirectResponse);
    return redirectResponse;
  }

  if (userId && !isLoginPath(pathname)) {
    let allowed = false;
    try {
      const { data, error } = await supabase
        .from("organization_members")
        .select("id")
        .eq("profile_id", userId)
        .eq("status", "active")
        .limit(1);
      allowed = !error && Array.isArray(data) && data.length > 0;
    } catch {
      allowed = false;
    }

    if (!allowed) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.search = "";
      const redirectResponse = NextResponse.redirect(url);
      copyAuthResponse(supabaseResponse, redirectResponse);
      return redirectResponse;
    }
  }

  return supabaseResponse;
}
