CREATE TABLE "shared_recipes" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL,
    "servings" INTEGER NOT NULL,
    "image" TEXT NOT NULL DEFAULT '',
    "steps" TEXT NOT NULL,
    "ingredients" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shared_recipes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "shared_recipes_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "shared_recipes_ownerId_contentHash_key" ON "shared_recipes"("ownerId", "contentHash");
CREATE INDEX "shared_recipes_ownerId_id_idx" ON "shared_recipes"("ownerId", "id");
