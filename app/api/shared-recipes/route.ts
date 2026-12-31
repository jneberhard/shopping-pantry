import { getAuth } from '@/lib/auth';
import { cloudConfigured } from '@/lib/config';
import { getDb } from '@/lib/db';
import { sharedRecipeHandler } from '@/lib/shared-recipes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const handler = sharedRecipeHandler({
  configured: cloudConfigured,
  origin: () => new URL(process.env.BETTER_AUTH_URL!).origin,
  session: request => getAuth().api.getSession({ headers: request.headers }),
  database: getDb,
});
export const GET = handler;
export const POST = handler;
export const DELETE = handler;
