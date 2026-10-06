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
                    ? "inline-block border-b-2 border-[#0c2340] px-3 py-3 text-sm font-semibold text-[#0c2340]"
                    : "inline-block border-b-2 border-transparent px-3 py-3 text-sm font-medium text-slate-600 hover:text-slate-900"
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
