import { PaQueueHeader } from "@/components/pa/pa-queue-header";
import { PaSummaryCards } from "@/components/pa/pa-summary-cards";
import { PaWorkQueue } from "@/components/pa/pa-work-queue";
import { listPaQueue } from "@/data/prior-authorizations";

export default async function PriorAuthorizationsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const rows = listPaQueue(q);

  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-8">
      <PaQueueHeader query={q} />
      <p className="text-sm text-slate-500">
        Fictional development data — no real patient information.
      </p>
      <PaSummaryCards />
      <PaWorkQueue rows={rows} />
    </div>
  );
}
