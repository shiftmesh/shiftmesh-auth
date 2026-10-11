import type { ReactNode } from "react";

export function PatientStatusPanel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      <div className="mt-2 max-w-2xl text-[15px] leading-6 text-slate-600">{children}</div>
    </section>
  );
}
