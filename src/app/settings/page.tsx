import type { Metadata } from "next";
import { SettingsCenter } from "@/components/settings/settings-center";

export const metadata: Metadata = {
  title: "Settings · ShiftMesh Auth",
  description:
    "Prototype operational configuration for administrators. Settings are not saved.",
};

export default function SettingsPage() {
  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-8">
      <SettingsCenter />
    </div>
  );
}
