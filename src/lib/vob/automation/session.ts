export const ELIGIBILITY_WORKER_ROLE = "eligibility_worker";

const RUNTIME_ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

export type WorkerRows = {
  rows: readonly Record<string, unknown>[];
};

/**
 * A connection authenticated as one organization runtime.
 * close() must destroy the session. It must not return the connection to a pool.
 */
export type WorkerConnection = {
  query(sql: string, params?: readonly unknown[]): Promise<WorkerRows>;
  close(): Promise<void>;
};

export type RuntimeSession = {
  readonly runtimeRole: string;
  readonly organizationId: string;
  closed: boolean;
  query(sql: string, params?: readonly unknown[]): Promise<WorkerRows>;
  close(): Promise<void>;
};

export type SessionIdentity = {
  sessionUser: string;
  currentUser: string;
};

export function isRuntimeRoleName(value: string) {
  return RUNTIME_ROLE_NAME.test(value);
}

export async function readSessionIdentity(
  session: Pick<RuntimeSession, "query">,
): Promise<SessionIdentity> {
  const { rows } = await session.query(
    "select session_user::text as session_user, current_user::text as current_user",
  );
  const row = rows[0];
  const sessionUser = row?.session_user;
  const currentUser = row?.current_user;
  if (typeof sessionUser !== "string" || typeof currentUser !== "string") {
    throw new Error("Eligibility runtime session did not return its identity");
  }
  return { sessionUser, currentUser };
}

export async function assertSessionIdentity(
  session: Pick<RuntimeSession, "query">,
  expected: SessionIdentity,
) {
  const actual = await readSessionIdentity(session);
  if (
    actual.sessionUser !== expected.sessionUser ||
    actual.currentUser !== expected.currentUser
  ) {
    throw new Error("Eligibility runtime session identity did not match");
  }
}

/**
 * Opens one connection as a runtime login. The caller supplies the connection.
 * This module does not read passwords, environment files, or a hosted database.
 * The session is closed if the authenticated role is not the expected runtime.
 */
export async function openRuntimeSession(input: {
  runtimeRole: string;
  organizationId: string;
  connect: () => Promise<WorkerConnection>;
}): Promise<RuntimeSession> {
  if (!isRuntimeRoleName(input.runtimeRole) || input.runtimeRole === ELIGIBILITY_WORKER_ROLE) {
    throw new Error("Eligibility runtime role name is not allowed");
  }
  const connection = await input.connect();
  const session: RuntimeSession = {
    runtimeRole: input.runtimeRole,
    organizationId: input.organizationId,
    closed: false,
    async query(sql, params) {
      if (session.closed) {
        throw new Error("Eligibility runtime session is closed");
      }
      return connection.query(sql, params);
    },
    async close() {
      if (session.closed) {
        return;
      }
      await connection.close();
      session.closed = true;
    },
  };
  if (exposesPoolRelease(connection)) {
    try {
      await session.close();
    } catch {
      // The connection is still unusable. Reject it below.
    }
    throw new Error("Eligibility runtime connections cannot be returned to a pool");
  }
  try {
    await assertSessionIdentity(session, {
      sessionUser: input.runtimeRole,
      currentUser: input.runtimeRole,
    });
  } catch (error) {
    await session.close();
    throw error;
  }
  return session;
}

function exposesPoolRelease(connection: object) {
  return "release" in connection && typeof connection.release === "function";
}
