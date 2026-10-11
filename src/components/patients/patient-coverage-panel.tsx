import { DefinitionList } from "@/components/patients/definition-list";
import { PatientStatusPanel } from "@/components/patients/patient-status-panel";
import {
  COVERAGE_EMPTY_BODY,
  COVERAGE_EMPTY_TITLE,
  ELIGIBILITY_NOTE,
  PRIMARY_EMPTY_MESSAGE,
  SECONDARY_EMPTY_MESSAGE,
  coverageFieldList,
  type PatientCoverage,
  type PatientCoverageResult,
} from "@/lib/patients/coverage";

function CoverageRankCard({
  title,
  coverage,
  emptyMessage,
}: {
  title: string;
  coverage: PatientCoverage | null;
  emptyMessage: string;
}) {
  return (
    <div className="rounded-lg border border-slate-200 p-4">
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      {coverage ? (
        <div className="mt-4">
          <DefinitionList fields={coverageFieldList(coverage)} />
        </div>
      ) : (
        <p className="mt-2 text-[15px] leading-6 text-slate-600">{emptyMessage}</p>
      )}
    </div>
  );
}

export function PatientCoveragePanel({ result }: { result: PatientCoverageResult }) {
  if (result.status === "restricted") {
    return (
      <PatientStatusPanel title="Insurance coverage is limited to operational roles">
        Scheduler membership does not include insurance policies. An administrator, manager,
        or VOB/PA specialist in this organization can view coverage.
      </PatientStatusPanel>
    );
  }

  if (result.status !== "ok") {
    return (
      <PatientStatusPanel title="Insurance coverage could not be loaded">
        The coverage record is temporarily unavailable. Refresh the page and try again.
      </PatientStatusPanel>
    );
  }

  if (!result.primary && !result.secondary) {
    return (
      <PatientStatusPanel title={COVERAGE_EMPTY_TITLE}>{COVERAGE_EMPTY_BODY}</PatientStatusPanel>
    );
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">Insurance coverage</h2>
      <p className="mt-1 text-[15px] text-slate-600">{ELIGIBILITY_NOTE}</p>
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <CoverageRankCard
          title="Primary insurance"
          coverage={result.primary}
          emptyMessage={PRIMARY_EMPTY_MESSAGE}
        />
        <CoverageRankCard
          title="Secondary insurance"
          coverage={result.secondary}
          emptyMessage={SECONDARY_EMPTY_MESSAGE}
        />
      </div>
    </section>
  );
}
