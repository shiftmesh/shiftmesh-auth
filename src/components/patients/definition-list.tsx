type Field = { label: string; value: string };

export function DefinitionList({ fields }: { fields: Field[] }) {
  return (
    <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
      {fields.map((field) => (
        <div key={field.label}>
          <dt className="text-xs tracking-wide text-slate-500 uppercase">{field.label}</dt>
          <dd className="mt-1 text-[15px] text-slate-900">{field.value}</dd>
        </div>
      ))}
    </dl>
  );
}
