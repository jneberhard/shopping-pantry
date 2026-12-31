import type { Prisma, PrismaClient } from '@/generated/prisma/client';

export function kitchenAccess(userId: string): Prisma.HouseholdWhereInput {
  return { OR: [{ ownerId: userId }, { members: { some: { userId } } }] };
}

export function ownedKitchen(db: PrismaClient, ownerId: string) {
  return db.household.upsert({
    where: { ownerId },
    create: { ownerId },
    update: {},
    select: { id: true },
  });
}

export const kitchenIdPattern = /^[a-zA-Z0-9_-]{1,100}$/;
