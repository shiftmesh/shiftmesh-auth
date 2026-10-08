import { VobQueueHeader } from "@/components/vob/vob-queue-header";
import { VobSummaryCards } from "@/components/vob/vob-summary-cards";
import { VobWorkQueue } from "@/components/vob/vob-work-queue";
import { listVobQueue } from "@/data/vob";

export default async function VobQueuePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const rows = listVobQueue(q);

  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-8">
      <VobQueueHeader query={q} />
      <p className="text-sm text-slate-500">
        Fictional development data — no real patient information.
      </p>
      <VobSummaryCards />
      <VobWorkQueue rows={rows} />
    </div>
  );
}
