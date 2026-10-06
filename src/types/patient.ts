export type PatientId = string;

/**
 * Fictional patient record for the prototype.
 * Do not populate with real PHI.
 */
export type Patient = {
  id: PatientId;
  displayName: string;
  dateOfBirth: string;
  memberId: string;
};
