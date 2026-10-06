import type { ReportBarItem } from "@/types/reports";

export function BarList({ items }: { items: ReportBarItem[] }) {
  const max = Math.max(...items.map((item) => item.count), 1);

  return (
    <ul className="space-y-3">
      {items.map((item) => {
        const width = Math.max(4, Math.round((item.count / max) * 100));
        return (
          <li key={item.id}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-[15px]">
              <span className="text-slate-800">{item.label}</span>
              <span className="shrink-0 font-semibold tabular-nums text-slate-900">
                {item.count}
                <span className="ml-2 text-xs font-medium text-slate-500">
                  {item.source === "census" ? "census" : "sample"}
                </span>
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-[#0c2340]"
                style={{ width: `${width}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
