import { getOperatorContext } from "@/lib/auth/membership";
import {
  buildExceptionBoard,
  type EligibilityReview,
  type ExceptionBoard,
  type PaExceptionCase,
} from "@/lib/exceptions/consolidate";
import type { FactRead } from "@/lib/prior-authorization/model";
import { listOrganizationPriorAuthorizations } from "@/lib/prior-authorization/read";
import { listEligibilityExceptions, listVobExceptionSubjects } from "@/lib/vob/read";

const FAILED: FactRead = { attempts: 0, unavailable: true, transient: false };

export type ExceptionBoardResult =
  | { status: "ok"; board: ExceptionBoard }
  | { status: "restricted" }
  | { status: "unauthenticated" }
  | { status: "no-membership" };

export async function loadExceptionBoard(evaluatedAt: string): Promise<ExceptionBoardResult> {
  const access = await getOperatorContext();
  if (access.status === "unauthenticated") return { status: "unauthenticated" };
  if (access.status === "no-membership") return { status: "no-membership" };
  if (access.status !== "ok") return { status: "restricted" };
  if (access.operator.role === "scheduler") return { status: "restricted" };

  const [priorAuthorizations, reviews, subjects] = await Promise.all([
    listOrganizationPriorAuthorizations(),
    listEligibilityExceptions(),
    listVobExceptionSubjects(),
  ]);
  if (
    priorAuthorizations.status === "unauthenticated" ||
    reviews.status === "unauthenticated" ||
    subjects.status === "unauthenticated"
  ) {
    return { status: "unauthenticated" };
  }
  if (
    priorAuthorizations.status === "restricted" ||
    reviews.status === "restricted" ||
    subjects.status === "restricted" ||
    priorAuthorizations.status === "no-membership"
  ) {
    return { status: "restricted" };
  }

  const priorAuthorizationRead: FactRead =
    priorAuthorizations.status === "error"
      ? {
          attempts: priorAuthorizations.attempts ?? 1,
          unavailable: true,
          transient: priorAuthorizations.transient === true,
        }
      : { attempts: 1, unavailable: false, transient: false };
  const eligibilityRead: FactRead =
    reviews.status === "error"
      ? { attempts: reviews.attempts, unavailable: true, transient: reviews.transient }
      : FAILED;
  const subjectRead: FactRead =
    subjects.status === "error"
      ? { attempts: subjects.attempts, unavailable: true, transient: subjects.transient }
      : { attempts: 1, unavailable: false, transient: false };

  const dueByCase = new Map<string, string | null>();
  if (subjects.status === "ok") {
    for (const subject of subjects.subjects) dueByCase.set(subject.id, subject.dueOn);
  }

  const eligibilityReviews: EligibilityReview[] | null =
    reviews.status === "ok"
      ? reviews.items.map((item) => ({
          organizationId: access.operator.organizationId,
          vobCaseId: item.vobCaseId,
          vobCode: item.vobCode,
          dueOn: dueByCase.get(item.vobCaseId) ?? null,
          reason: item.reason,
          receivedAt: item.receivedAt,
        }))
      : null;

  const cases: PaExceptionCase[] | null =
    priorAuthorizations.status === "ok"
      ? priorAuthorizations.cases.map((item) => ({
          id: item.id,
          organizationId: item.organizationId,
          caseCode: item.caseCode,
          dueOn: item.dueOn,
          serviceName: item.serviceName,
          procedureCode: item.procedureCode,
          serviceOn: item.serviceOn,
          payerName: item.payerName,
          planType: item.planType,
          documentItems: item.documentItems,
          eligibility: item.eligibility,
          documentRead: item.documentRead,
          eligibilityRead: item.eligibilityRead,
          queueStatus: item.queueStatus,
          decision: item.decision,
          usedUnits: item.usedUnits,
        }))
      : null;

  return {
    status: "ok",
    board: buildExceptionBoard({
      boundOrganizationId: access.operator.organizationId,
      evaluatedAt,
      priorAuthorizations: cases,
      priorAuthorizationRead,
      vobSubjects: subjects.status !== "ok" || subjects.truncated ? null : subjects.subjects,
      vobRead: subjects.status === "error" ? subjectRead : { attempts: 1, unavailable: false, transient: false },
      eligibilityReviews,
      eligibilityRead: reviews.status === "error" ? eligibilityRead : { attempts: 1, unavailable: false, transient: false },
    }),
  };
}
