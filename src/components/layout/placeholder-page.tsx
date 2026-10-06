import { PageHeader } from "@/components/layout/page-header";

type PlaceholderPageProps = {
  title: string;
  description: string;
};

export function PlaceholderPage({ title, description }: PlaceholderPageProps) {
  return (
    <div className="space-y-4">
      <PageHeader title={title} description={description} />
      <p className="text-xs text-slate-500">
        Prototype MVP. Fictional data only. No real PHI.
      </p>
    </div>
  );
}
