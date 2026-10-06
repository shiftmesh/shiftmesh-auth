import { SectionCard } from "@/components/dashboard/section-card";
import { StatusBadge, riskLabel } from "@/components/dashboard/status-badge";
import type { DashboardExpiration } from "@/types/dashboard";

export function ExpirationTable({ items }: { items: DashboardExpiration[] }) {
  return (
    <SectionCard
      title="Upcoming Authorization Expirations"
      subtitle="14 days upcoming · 7 days high · 3 days urgent · expired critical"
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] border-collapse text-left text-sm">
          <caption className="sr-only">
            Fictional upcoming authorization expirations and risk levels
          </caption>
          <thead>
            <tr className="border-b border-slate-200 text-xs tracking-wide text-slate-500 uppercase">
              <th scope="col" className="py-2 pr-3 font-medium">
                Patient
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Service
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Expiration
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Remaining Units
              </th>
              <th scope="col" className="py-2 font-medium">
                Risk
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} className="border-b border-slate-100 last:border-0">
                <td className="py-3 pr-3 font-medium text-slate-900">
                  {item.patientName}
                </td>
                <td className="py-3 pr-3 text-slate-700">{item.service}</td>
                <td className="py-3 pr-3 text-slate-700">{item.expirationLabel}</td>
                <td className="py-3 pr-3 text-slate-700">{item.remainingUnits}</td>
                <td className="py-3">
                  <StatusBadge label={riskLabel(item.risk)} variant={item.risk} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}
