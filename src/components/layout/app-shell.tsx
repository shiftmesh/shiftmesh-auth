import type { ReactNode } from "react";
import { Sidebar } from "@/components/layout/sidebar";

type AppShellProps = {
  children: ReactNode;
  displayName: string;
  roleLabel: string;
  organizationName: string;
  localDevelopment: boolean;
};

export function AppShell({
  children,
  displayName,
  roleLabel,
  organizationName,
  localDevelopment,
}: AppShellProps) {
  return (
    <div className="flex min-h-full">
      <Sidebar
        displayName={displayName}
        roleLabel={roleLabel}
        organizationName={organizationName}
        localDevelopment={localDevelopment}
      />
      <main className="min-w-0 flex-1 overflow-x-hidden bg-[#eef2f6] px-6 py-7 lg:px-10 lg:py-8">
        {children}
      </main>
    </div>
  );
}
