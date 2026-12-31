import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthEndpoint, sensitiveSessionMiddleware } from 'better-auth/api';
import { deleteSessionCookie } from 'better-auth/cookies';
import { z } from 'zod';
import { getDb } from './db';

const confirmation = z.strictObject({
  password: z.string().min(1).max(128),
  confirmation: z.literal('DELETE'),
});

export const accountDeletion = {
  id: 'stock-simmer-account-deletion',
  endpoints: {
    deleteKitchenAccount: createAuthEndpoint('/delete-kitchen-account', {
      method: 'POST',
      requireHeaders: true,
      use: [sensitiveSessionMiddleware],
      body: confirmation,
    }, async ctx => {
      const { user, session } = ctx.context.session;
      if (ctx.headers?.get('origin') !== new URL(process.env.BETTER_AUTH_URL!).origin) {
        throw APIError.from('FORBIDDEN', { code: 'INVALID_ORIGIN', message: 'Invalid request origin.' });
      }
      if (ctx.headers?.get('x-kitchen-account') !== user.id) {
        throw APIError.from('UNAUTHORIZED', { code: 'ACCOUNT_CHANGED', message: 'Sign in again to delete your account.' });
      }

      const db = getDb();
      const credential = await db.account.findFirst({
        where: { userId: user.id, providerId: 'credential' },
        select: { id: true, password: true },
      });
      if (!credential?.password || !await ctx.context.password.verify({
        hash: credential.password,
        password: ctx.body.password,
      })) {
        throw APIError.from('BAD_REQUEST', { code: 'INVALID_PASSWORD', message: 'The current password did not match.' });
      }

      await db.$transaction(async tx => {
        // Membership removal uses the same revision boundary as a kitchen save.
        await tx.household.updateMany({
          where: { members: { some: { userId: user.id } } },
          data: { revision: { increment: 1 } },
        });
        // The user foreign keys cascade only through owned data and memberships.
        const deleted = await tx.user.deleteMany({
          where: {
            id: user.id,
            accounts: { some: { id: credential.id, password: credential.password } },
            sessions: { some: { id: session.id, expiresAt: { gt: new Date() } } },
          },
        });
        if (deleted.count !== 1) {
          throw APIError.from('UNAUTHORIZED', { code: 'ACCOUNT_CHANGED', message: 'Sign in again to delete your account.' });
        }
        await tx.verification.deleteMany({
          where: { value: user.id, identifier: { startsWith: 'reset-password:' } },
        });
      });

      deleteSessionCookie(ctx);
      return ctx.json({ deleted: true });
    }),
  },
} satisfies BetterAuthPlugin;
