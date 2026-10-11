/**
 * Patient fields stored on public.patients.
 * Current insurance coverage is read from public.insurance_coverages.
 * VOB, authorization, documents, and activity live on other tables.
 */

export type OrganizationPatient = {
  id: string;
  organizationId: string;
  patientCode: string;
  displayName: string;
  program: string;
  createdAt: string;
  updatedAt: string;
};

export type PatientListResult =
  | {
      status: "ok";
      patients: OrganizationPatient[];
      total: number;
      matchCount: number;
      query: string;
      truncated: boolean;
    }
  | { status: "restricted" }
  | { status: "error" }
  | { status: "unauthenticated" }
  | { status: "no-membership" };

export type PatientLookupResult =
  | { status: "ok"; patient: OrganizationPatient }
  | { status: "not-found" }
  | { status: "restricted" }
  | { status: "error" }
  | { status: "unauthenticated" }
  | { status: "no-membership" };
