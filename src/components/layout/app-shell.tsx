import type { ReactNode } from "react";
import { Sidebar } from "@/components/layout/sidebar";

type AppShellProps = {
  children: ReactNode;
};

export function AppShell({ children }: AppShellProps) {
  return (
    <div className="flex min-h-full">
      <Sidebar />
      <main className="min-w-0 flex-1 overflow-x-hidden bg-[#eef2f6] px-6 py-7 lg:px-10 lg:py-8">
        {children}
      </main>
    </div>
  );
}
