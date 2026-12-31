CREATE TABLE "kitchen_members" (
    "householdId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kitchen_members_pkey" PRIMARY KEY ("householdId", "userId"),
    CONSTRAINT "kitchen_members_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "kitchen_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "kitchen_invites" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "redeemedAt" TIMESTAMP(3),
    "redeemedById" TEXT,

    CONSTRAINT "kitchen_invites_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "kitchen_invites_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "kitchen_invites_redeemedById_fkey" FOREIGN KEY ("redeemedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "kitchen_members_userId_idx" ON "kitchen_members"("userId");
CREATE INDEX "kitchen_invites_householdId_expiresAt_idx" ON "kitchen_invites"("householdId", "expiresAt");
CREATE UNIQUE INDEX "kitchen_invites_tokenHash_key" ON "kitchen_invites"("tokenHash");
