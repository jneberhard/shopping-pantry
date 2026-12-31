import { createHash, randomBytes } from 'node:crypto';
import type { PrismaClient } from '@/generated/prisma/client';
import { kitchenAccess, ownedKitchen } from './kitchen-access';

const inviteDuration = 48 * 60 * 60 * 1000;
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function listKitchens(db: PrismaClient, userId: string) {
  const own = await ownedKitchen(db, userId);
  const [kitchens, members, invites] = await Promise.all([
    db.household.findMany({
      where: kitchenAccess(userId),
      select: { id: true, ownerId: true, owner: { select: { name: true } } },
      orderBy: [{ owner: { name: 'asc' } }, { id: 'asc' }],
    }),
    db.kitchenMember.findMany({
      where: { householdId: own.id },
      select: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: 'asc' },
    }),
    db.kitchenInvite.findMany({
      where: { householdId: own.id, redeemedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, createdAt: true, expiresAt: true },
      orderBy: { createdAt: 'desc' },
    }),
  ]);
  return {
    kitchens: [
      { id: own.id, own: true, name: 'Your kitchen' },
      ...kitchens.filter(kitchen => kitchen.ownerId !== userId)
        .map(kitchen => ({ id: kitchen.id, own: false, name: kitchen.owner.name + '’s kitchen' })),
    ],
    members: members.map(member => member.user),
    invites,
  };
}

export async function createKitchenInvite(db: PrismaClient, ownerId: string) {
  const { id: householdId } = await ownedKitchen(db, ownerId);
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + inviteDuration);
  const invite = await db.$transaction(async tx => {
    await tx.kitchenInvite.deleteMany({ where: { householdId, expiresAt: { lte: now } } });
    const active = await tx.kitchenInvite.count({ where: { householdId, redeemedAt: null } });
    if (active >= 20) return null;
    return tx.kitchenInvite.create({
      data: { householdId, tokenHash: hashToken(token), expiresAt },
      select: { id: true, createdAt: true, expiresAt: true },
    });
  });
  return invite && { ...invite, token };
}

export async function joinKitchen(db: PrismaClient, userId: string, token: string) {
  return db.$transaction(async tx => {
    const invite = await tx.kitchenInvite.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { household: { select: { ownerId: true } } },
    });
    const now = new Date();
    if (!invite || invite.expiresAt <= now) return null;
    if (invite.household.ownerId === userId) return { own: true as const };

    const membership = { householdId: invite.householdId, userId };
    const claimed = await tx.kitchenInvite.updateMany({
      where: { id: invite.id, redeemedAt: null, expiresAt: { gt: now } },
      data: { redeemedAt: now, redeemedById: userId },
    });
    if (claimed.count === 0) {
      // A retry after a lost response may continue for the same active member.
      const redeemed = await tx.kitchenInvite.findFirst({
        where: { id: invite.id, redeemedById: userId },
        select: { id: true },
      });
      if (!redeemed || !await tx.kitchenMember.findUnique({
        where: { householdId_userId: membership },
      })) return null;
    } else {
      await tx.kitchenMember.upsert({
        where: { householdId_userId: membership },
        create: membership,
        update: {},
      });
    }
    return { kitchenId: invite.householdId };
  });
}

export async function cancelKitchenInvite(db: PrismaClient, ownerId: string, id: string) {
  await db.kitchenInvite.deleteMany({ where: { id, redeemedAt: null, household: { ownerId } } });
}

export async function removeKitchenMember(db: PrismaClient, ownerId: string, userId: string) {
  await db.$transaction(async tx => {
    const kitchen = await tx.household.findUnique({ where: { ownerId }, select: { id: true } });
    if (!kitchen) return;
    // Serialize access removal with kitchen saves and invalidate pending revisions.
    const locked = await tx.household.updateMany({
      where: { id: kitchen.id, ownerId, members: { some: { userId } } },
      data: { revision: { increment: 1 } },
    });
    if (locked.count) await tx.kitchenMember.deleteMany({ where: { householdId: kitchen.id, userId } });
  });
}
