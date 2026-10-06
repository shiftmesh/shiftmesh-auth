import { notFound } from "next/navigation";
import { PatientProfileHeader } from "@/components/patients/patient-profile-header";
import { ProfileTabContent } from "@/components/patients/profile-tab-content";
import { ProfileTabs } from "@/components/patients/profile-tabs";
import { getPatientById, parseProfileTab, patients } from "@/data/patients";

export function generateStaticParams() {
  return patients.map((patient) => ({ id: patient.id }));
}

export default async function PatientProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { id } = await params;
  const { tab } = await searchParams;
  const patient = getPatientById(id);

  if (!patient) {
    notFound();
  }

  const activeTab = parseProfileTab(tab);

  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-6">
      <PatientProfileHeader patient={patient} />
      <ProfileTabs patientId={patient.id} activeTab={activeTab} />
      <ProfileTabContent patient={patient} tab={activeTab} />
    </div>
  );
}
