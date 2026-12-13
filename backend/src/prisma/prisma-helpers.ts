import { Prisma } from '@prisma/client';

export const DEFAULT_TX_OPTIONS = {
  maxWait: 10_000,
  timeout: 15_000,
} as const;

export function isUniqueConstraintViolation(
  error: unknown,
  field: string,
  constraintName: string,
): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== 'P2002'
  ) {
    return false;
  }

  const target = error.meta?.target;
  if (Array.isArray(target) && target.includes(field)) {
    return true;
  }

  const driverFields = (
    error.meta?.driverAdapterError as
      | { cause?: { constraint?: { fields?: string[] } } }
      | undefined
  )?.cause?.constraint?.fields;
  if (Array.isArray(driverFields) && driverFields.includes(field)) {
    return true;
  }

  return error.message.includes(constraintName);
}

export async function getDbClockTimestamp(
  tx: Prisma.TransactionClient,
): Promise<Date> {
  const [{ now }] = await tx.$queryRaw<Array<{ now: Date }>>`
    SELECT clock_timestamp() AS "now"
  `;
  return now;
}
