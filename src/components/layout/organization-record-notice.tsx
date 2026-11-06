import { usesLocalDevelopmentDatabase } from "@/lib/env";

export function OrganizationRecordNotice({ subject }: { subject: string }) {
  const localDevelopment = usesLocalDevelopmentDatabase();
  return (
    <p className="text-sm text-slate-500">
      {localDevelopment
        ? `${subject} from the signed-in account. This local development database holds fictional records only. No real patient information.`
        : `${subject} from the signed-in account.`}
    </p>
  );
}
