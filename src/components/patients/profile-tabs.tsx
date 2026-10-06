import Link from "next/link";
import { PROFILE_TABS, type ProfileTab } from "@/types/patient";

export function ProfileTabs({
  patientId,
  activeTab,
}: {
  patientId: string;
  activeTab: ProfileTab;
}) {
  return (
    <nav aria-label="Patient profile sections" className="border-b border-slate-200">
      <ul className="flex flex-wrap gap-1">
        {PROFILE_TABS.map((tab) => {
          const href =
            tab.id === "overview"
              ? `/patients/${patientId}`
              : `/patients/${patientId}?tab=${tab.id}`;
          const current = tab.id === activeTab;
          return (
            <li key={tab.id}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={
                  current
                    ? "inline-block rounded-md bg-[#0c2340] px-3.5 py-2 text-sm font-semibold text-white"
                    : "inline-block rounded-md px-3.5 py-2 text-sm font-medium text-slate-600 hover:bg-white hover:text-slate-900"
                }
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
