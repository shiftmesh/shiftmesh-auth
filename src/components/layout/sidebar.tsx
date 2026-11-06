"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "@/lib/auth/actions";
import { APP_NAME, APP_SUBTITLE, NAV_ITEMS } from "@/lib/constants";

type SidebarProps = {
  displayName: string;
  roleLabel: string;
  organizationName: string;
  localDevelopment: boolean;
};

function isActivePath(href: string, pathname: string) {
  if (href === "/") {
    return pathname === "/";
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function Sidebar({
  displayName,
  roleLabel,
  organizationName,
  localDevelopment,
}: SidebarProps) {
  const pathname = usePathname();

  return (
    <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col bg-[#0c2340] text-slate-200">
      <div className="border-b border-white/10 px-5 py-6">
        <p className="text-base leading-snug font-semibold tracking-tight text-white">
          {APP_NAME}
        </p>
        <p className="mt-1.5 text-xs tracking-wide text-slate-300">
          {APP_SUBTITLE}
        </p>
      </div>
      <nav aria-label="Main" className="flex flex-1 flex-col gap-0.5 p-3">
        {NAV_ITEMS.map((item) => {
          const active = isActivePath(item.href, pathname);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={
                active
                  ? "rounded-md bg-white/12 px-3 py-2.5 text-sm font-medium text-white ring-1 ring-white/15"
                  : "rounded-md px-3 py-2.5 text-sm font-medium text-slate-300 hover:bg-white/8 hover:text-white"
              }
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-white/10 px-4 py-4">
        <p className="truncate text-sm font-medium text-white">{displayName}</p>
        <p className="mt-0.5 text-xs text-slate-300">{roleLabel}</p>
        <p className="mt-0.5 truncate text-[11px] text-slate-400">
          {organizationName}
        </p>
        <form action={signOut} className="mt-3">
          <button
            type="submit"
            className="text-xs font-medium text-slate-200 underline-offset-2 hover:text-white hover:underline"
          >
            Sign out
          </button>
        </form>
        {localDevelopment ? (
          <p className="mt-3 text-[11px] leading-4 text-slate-400">
            Local development. Fictional records only. No real PHI.
          </p>
        ) : null}
      </div>
    </aside>
  );
}
