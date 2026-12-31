import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { PrismaClient, Prisma } from '@/generated/prisma/client';

const label = z.string().trim().min(1).max(100);
const unit = z.enum(['each','can','jar','bottle','bag','box','package','clove','slice','g','kg','oz','lb','ml','l','tsp','tbsp','cup']);
const recipeId = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);

// The same field/quantity limits as a private recipe. Unknown fields (including
// kitchen IDs, account IDs and private record IDs) are removed rather than stored.
export const sharedRecipeSchema = z.object({
  name: label,
  description: z.string().trim().max(300).default(''),
  category: label,
  minutes: z.number().int().min(1).max(1440),
  servings: z.number().int().min(1).max(100),
  // Only the existing approved image host; never accept data URLs or uploaded scans.
  image: z.union([z.literal(''), z.url().max(2048).regex(/^https:\/\/images\.unsplash\.com\//)]).default(''),
  steps: z.string().trim().min(1).max(20000),
  ingredients: z.array(z.object({
    name: label,
    quantity: z.number().finite().gt(0).max(1000000),
    unit,
  })).min(1).max(100),
});
export type SharedRecipeInput = z.infer<typeof sharedRecipeSchema>;

const publishSchema = z.object({ recipe: sharedRecipeSchema });
const removeSchema = z.object({ id: recipeId });
export const maxSharedRecipes = 100;
export const pageSize = 30;
const maxRequestBytes = 128 * 1024;
const projection = {
  id: true, ownerId: true, name: true, description: true, category: true,
  minutes: true, servings: true, image: true, steps: true, ingredients: true,
} as const;

type StoredRecipe = Prisma.SharedRecipeGetPayload<{select: typeof projection}>;
function forReader(row: StoredRecipe, userId: string) {
  // Explicit response projection: never return ownerId, emails, or other private metadata.
  return {
    id: row.id, name: row.name, description: row.description, category: row.category,
    minutes: row.minutes, servings: row.servings, image: row.image, steps: row.steps,
    ingredients: row.ingredients, owned: row.ownerId === userId,
  };
}

export async function listSharedRecipes(db: PrismaClient, userId: string, q: string, cursor: string | null, mine: boolean) {
  // Keyset pagination remains usable if a previous page's last item was unpublished.
  const where: Prisma.SharedRecipeWhereInput = {
    ...(mine ? { ownerId: userId } : {}),
    ...(cursor ? { id: { lt: cursor } } : {}),
    ...(q ? { name: { contains: q.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } } : {}),
  };
  const rows = await db.sharedRecipe.findMany({
    where, orderBy: { id: 'desc' }, take: pageSize + 1, select: projection,
  });
  const page = rows.slice(0, pageSize);
  return {
    recipes: page.map(row => forReader(row, userId)),
    nextCursor: rows.length > pageSize ? page[page.length - 1].id : null,
  };
}

export async function publishSharedRecipe(db: PrismaClient, userId: string, recipe: SharedRecipeInput) {
  const contentHash = createHash('sha256').update(JSON.stringify(recipe)).digest('hex');
  // Separate snapshots; no change to kitchen stores. Identical retries are idempotent.
  // Serializable isolation prevents concurrent publishes from bypassing the account cap.
  return db.$transaction(async tx => {
    const existing = await tx.sharedRecipe.findUnique({
      where: { ownerId_contentHash: { ownerId: userId, contentHash } },
      select: projection,
    });
    if (existing) return { recipe: forReader(existing, userId), created: false };
    if (await tx.sharedRecipe.count({ where: { ownerId: userId } }) >= maxSharedRecipes) return null;
    const row = await tx.sharedRecipe.create({
      data: { ...recipe, ownerId: userId, contentHash },
      select: projection,
    });
    return { recipe: forReader(row, userId), created: true };
  }, { isolationLevel: 'Serializable' });
}

export async function unpublishSharedRecipe(db: PrismaClient, userId: string, id: string) {
  // Atomic owner check; unknown and another user's ID both produce 404.
  const result = await db.sharedRecipe.deleteMany({ where: { id, ownerId: userId } });
  return result.count === 1;
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });

async function boundedJson(request: Request): Promise<{ok: true; data: unknown} | {ok: false; status: number; error: string}> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
    return {ok:false,status:415,error:'JSON_REQUIRED'};
  }
  if (Number(request.headers.get('content-length') ?? 0) > maxRequestBytes) return {ok:false,status:413,error:'TOO_LARGE'};
  const reader = request.body?.getReader();
  if (!reader) return {ok:false,status:400,error:'INVALID_JSON'};
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '', bytes = 0;
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxRequestBytes) {
        void reader.cancel().catch(() => undefined);
        return {ok:false,status:413,error:'TOO_LARGE'};
      }
      text += decoder.decode(value, {stream:true});
    }
    text += decoder.decode();
    return {ok:true,data:JSON.parse(text)};
  } catch {
    return {ok:false,status:400,error:'INVALID_JSON'};
  } finally {
    reader.releaseLock();
  }
}

// Dependency injection keeps security behavior exercisable without live credentials.
type Dependencies = {
  configured: () => boolean;
  origin: () => string;
  session: (request: Request) => Promise<{user:{id:string}} | null>;
  database: () => PrismaClient;
};
export function sharedRecipeHandler(deps: Dependencies) {
  return async function handle(request: Request): Promise<Response> {
    if (!deps.configured()) return json({error:'SETUP_REQUIRED'},503);
    const read = request.method === 'GET';
    if (!read && request.method !== 'POST' && request.method !== 'DELETE') return json({error:'METHOD_NOT_ALLOWED'},405);
    if (!read && request.headers.get('origin') !== deps.origin()) return json({error:'INVALID_ORIGIN'},403);
    try {
      const session = await deps.session(request);
      if (!session) return json({error:'UNAUTHORIZED'},401);
      const userId = session.user.id;
      if (request.headers.get('x-kitchen-account') !== userId) return json({error:'ACCOUNT_CHANGED'},412);
      if (read) {
        const params = new URL(request.url).searchParams;
        const q = (params.get('q') ?? '').trim();
        const cursor = params.get('cursor');
        const mine = params.get('mine');
        if(q.length > 100 || (cursor !== null && !recipeId.safeParse(cursor).success) || (mine !== null && mine !== '1')) {
          return json({error:'INVALID_REQUEST'},400);
        }
        return json(await listSharedRecipes(deps.database(),userId,q,cursor,mine==='1'));
      }
      const body = await boundedJson(request);
      if (!body.ok) return json({error:body.error},body.status);
      if (request.method === 'POST') {
        const parsed = publishSchema.safeParse(body.data);
        if (!parsed.success) return json({error:'INVALID_RECIPE',message:'Check the ingredient quantities, units, recipe name and instructions.'},400);
        const result = await publishSharedRecipe(deps.database(),userId,parsed.data.recipe);
        return result
          ? json({recipe:result.recipe},result.created?201:200)
          : json({error:'RECIPE_LIMIT',message:'You can publish up to 100 recipes.'},409);
      }
      const parsed = removeSchema.safeParse(body.data);
      if (!parsed.success) return json({error:'INVALID_REQUEST'},400);
      const removed = await unpublishSharedRecipe(deps.database(), userId, parsed.data.id);
      return removed ? json({ok:true}) : json({error:'NOT_FOUND'},404);
    } catch (err) {
      const code = typeof err === 'object' && err && 'code' in err ? err.code : null;
      if(code==='P2034'||code==='P2002') return json({error:'RETRY',message:'Another change arrived. Try again.'},409);
      return json({error:'LIBRARY_UNAVAILABLE',message:'The recipe library is unavailable. Try again shortly.'},503);
    }
  };
}
