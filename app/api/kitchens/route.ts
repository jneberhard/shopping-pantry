import { z } from 'zod';
import { getAuth } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { cloudConfigured } from '@/lib/config';
import { kitchenIdPattern } from '@/lib/kitchen-access';
import { cancelKitchenInvite, createKitchenInvite, joinKitchen, listKitchens, removeKitchenMember } from '@/lib/kitchen-sharing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const changeSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('invite') }),
  z.object({ action: z.literal('join'), token: z.string().regex(/^[a-zA-Z0-9_-]{43}$/) }),
  z.object({ action: z.literal('cancel-invite'), id: z.string().regex(kitchenIdPattern) }),
  z.object({ action: z.literal('remove-member'), id: z.string().regex(kitchenIdPattern) }),
]);

async function handler(request: Request) {
  if (!cloudConfigured()) return json({ error: 'SETUP_REQUIRED' }, 503);
  const read = request.method === 'GET';
  if (!read && request.headers.get('origin') !== new URL(process.env.BETTER_AUTH_URL!).origin) {
    return json({ error: 'INVALID_ORIGIN' }, 403);
  }
  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return json({ error: 'UNAUTHORIZED' }, 401);
    const userId = session.user.id;
    if (request.headers.get('x-kitchen-account') !== userId) return json({ error: 'ACCOUNT_CHANGED' }, 412);
    const db = getDb();
    if (read) return json(await listKitchens(db, userId));

    if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'JSON_REQUIRED' }, 415);
    if (Number(request.headers.get('content-length')) > 1024) return json({ error: 'INVALID_REQUEST' }, 400);
    const body = await request.text();
    if (body.length > 1024) return json({ error: 'INVALID_REQUEST' }, 400);
    let raw: unknown;
    try { raw = JSON.parse(body); } catch { return json({ error: 'INVALID_REQUEST' }, 400); }
    const parsed = changeSchema.safeParse(raw);
    if (!parsed.success) return json({ error: 'INVALID_REQUEST' }, 400);
    const change = parsed.data;

    if (request.method === 'POST' && change.action === 'invite') {
      const invite = await createKitchenInvite(db, userId);
      if (!invite) return json({ error: 'INVITE_LIMIT' }, 409);
      const url = new URL('/join', process.env.BETTER_AUTH_URL!);
      url.hash = invite.token;
      return json({ id: invite.id, createdAt: invite.createdAt, expiresAt: invite.expiresAt, url: url.href }, 201);
    }
    if (request.method === 'POST' && change.action === 'join') {
      const result = await joinKitchen(db, userId, change.token);
      if (!result) return json({ error: 'INVITE_UNAVAILABLE' }, 404);
      if ('own' in result) return json({ error: 'OWN_INVITE' }, 409);
      return json(result);
    }
    if (request.method === 'DELETE' && change.action === 'cancel-invite') {
      await cancelKitchenInvite(db, userId, change.id);
      return json({ ok: true });
    }
    if (request.method === 'DELETE' && change.action === 'remove-member') {
      await removeKitchenMember(db, userId, change.id);
      return json({ ok: true });
    }
    return json({ error: 'INVALID_REQUEST' }, 400);
  } catch {
    return json({ error: 'SHARING_UNAVAILABLE' }, 503);
  }
}

export const GET = handler;
export const POST = handler;
export const DELETE = handler;
