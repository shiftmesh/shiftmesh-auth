import type { ReactNode } from "react";

type SectionCardProps = {
  title: string;
  subtitle?: string;
  children: ReactNode;
  emphasized?: boolean;
};

export function SectionCard({
  title,
  subtitle,
  children,
  emphasized = false,
}: SectionCardProps) {
  return (
    <section
      className={
        emphasized
          ? "rounded-xl border border-slate-200 bg-white p-6 shadow-md"
          : "rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
      }
    >
      <header className="mb-5">
        <h2
          className={
            emphasized
              ? "text-lg font-semibold text-slate-900"
              : "text-base font-semibold text-slate-900"
          }
        >
          {title}
        </h2>
        {subtitle ? (
          <p className="mt-1 text-[15px] text-slate-600">{subtitle}</p>
        ) : null}
      </header>
      {children}
    </section>
  );
}
