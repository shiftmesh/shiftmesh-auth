import type { ReactNode } from "react";
import Link from "next/link";

export function ReportSection({
  title,
  description,
  href,
  linkLabel,
  children,
}: {
  title: string;
  description?: string;
  href?: string;
  linkLabel?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          {description ? (
            <p className="mt-1 max-w-3xl text-[15px] text-slate-600">{description}</p>
          ) : null}
        </div>
        {href && linkLabel ? (
          <Link
            href={href}
            className="text-sm font-medium text-[#0c2340] underline-offset-2 hover:underline"
          >
            {linkLabel}
          </Link>
        ) : null}
      </header>
      {children}
    </section>
  );
}
