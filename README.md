# Stock & Simmer

A responsive kitchen app with pantry audits, recipes, weekly meal plans, a calendar, cooking history, and a shopping list calculated from missing ingredients.

The app now uses **Next.js + Prisma 7 + PostgreSQL (Neon)**, is configured for **Vercel**, and uses **pnpm**. Better Auth handles account creation, email/password login, sessions, logout, and optional password recovery. No separate authentication subscription is required for sign-in.

## Android app

The [Android project](android/README.md) packages the live site as an installable app for Android 7.0 and newer. It uses the same accounts, shared kitchens, and offline shopping list.

## Local preview

Use Node.js 22.12+ and pnpm 10.34.0 (pinned in `package.json`).

```powershell
pnpm install
pnpm dev
```

Open http://localhost:3001. Without cloud environment variables the app runs in local demo mode, and the login screen explains that cloud setup is pending. Existing local kitchen data is preserved.

## Create Neon and connect locally

1. In the Neon console, create a project named `pantry-table`. Select a region close to your intended Vercel function region. The default PostgreSQL database `neondb` is fine.
2. Open the project's **Connect** dialog. Select your branch, database, and role.
3. With connection pooling enabled, copy the PostgreSQL URL into `DATABASE_URL`. Its hostname includes `-pooler`.
4. Turn pooling off and put that connection string in `DIRECT_URL`. Prisma migrations use this direct connection; application requests use the pooled one. Keep Neon's SSL settings in both URLs. See [Neon connection pooling](https://neon.com/docs/connect/connection-pooling).
5. Copy `.env.example` to `.env` in this project. Fill in the two URLs locally; keep credentials out of chat and Git.

```powershell
Copy-Item -LiteralPath .env.example -Destination .env
```

6. Generate a session secret locally and place it in `BETTER_AUTH_SECRET`:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

7. Keep `BETTER_AUTH_URL=http://localhost:3001` locally. Then create the tables and confirm connectivity:

```powershell
pnpm db:migrate
pnpm db:check
pnpm dev
```

The initial SQL migration is checked in under `prisma/migrations`. `db:migrate` uses `prisma migrate deploy`; it applies pending migrations and does not reset the database. Do not use `db push` to replace this migration workflow.

8. Visit `/login`, create an account, and sign in. New account kitchens start empty. To bring in the guest kitchen saved in this browser, open **Your kitchen → Import this device’s kitchen**. This explicit import replaces the account kitchen; download a backup first if needed.

## Deploy on Vercel

1. Push this project to your Git repository and import the repository into Vercel. Use the project root and the **Next.js** framework preset.
2. `vercel.json` uses `pnpm install --frozen-lockfile` and `pnpm build`. Keep `pnpm-lock.yaml` committed. The production build generates Prisma Client and copies browser assets from `dist/` to `public/`.
3. Add these values under **Settings → Environment Variables** for the intended environment:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Neon pooled PostgreSQL connection string |
| `DATABASE_URL_UNPOOLED` or `DIRECT_URL` | Neon direct PostgreSQL connection string, for migration tooling; the Vercel integration supplies `DATABASE_URL_UNPOOLED` automatically |
| `BETTER_AUTH_SECRET` | A generated secret of at least 32 characters |
| `BETTER_AUTH_URL` | Your exact deployed origin, e.g. `https://your-app.vercel.app` |
| `RESEND_API_KEY` | Enables password recovery and verification email with the sender below |
| `AUTH_EMAIL_FROM` | Optional; a verified sender such as `Stock & Simmer <accounts@your-domain.com>` |
| `AUTH_VERIFY_EMAIL` | Verification emails default to enabled when Resend is configured. Set to `false` to disable verification emails. |
| `AUTH_REQUIRE_VERIFIED_EMAIL` | Optional; set to `true` after testing verification delivery to require verification on new sign-ins |

4. Apply migrations to the production Neon database once using `pnpm db:migrate` from a trusted terminal configured for that database. Builds intentionally do not run database migrations automatically.
5. Deploy/redeploy after changing environment variables. Use the same deployed origin on both devices and sign into the same account. The app refreshes while visible approximately every 15 seconds and when a tab regains focus or a connection returns.

Use a separate Neon branch/database and secret for development and preview deployments. Set each preview's `BETTER_AUTH_URL` to its actual origin; authentication rejects requests from other origins. See [Vercel environment variables](https://vercel.com/docs/environment-variables).

## Accounts and data

- Every kitchen API request verifies the session server-side. An account can access its own kitchen and kitchens where it is a current member. The server checks membership for each shared read or write.
- Accounts, sessions, pantry records, recipes, recipe ingredients, plans, shopping extras, checks, and cooking history are relational Prisma models. Cooking history retains a recipe's name after recipe deletion.
- Each account keeps its own kitchen and can join kitchens its owners share. Personal and shared kitchen caches and pending offline changes use separate keys.
- Better Auth handles password hashing and secure session cookies. Database-backed auth rate limiting works across server instances.
- Account caches use separate browser-storage keys. Signing into an account does not silently import the guest kitchen. **Your kitchen → Sign out and clear this device** clears the signed-in account cache and guest kitchen; it leaves the synced kitchen intact. If changes are unsynced, download a backup or wait for sync before clearing.
- Signed-in edits save locally first, then sync. The complete kitchen is validated and written in one transaction with an optimistic revision check. Independent record edits merge; edits to the same record pause for an explicit choice with both backups available.
- Open Stock & Simmer while connected to save the app files and your shopping list on this browser. When **Available offline on this device** appears on the shopping list, reopening the site without a connection opens the saved list. Check-offs are saved locally and sync when the site is open again with a connection and the same account is signed in. Signing out hides the account’s offline list. Clearing browser data can remove changes that haven’t synced.
- Sync currently replaces the household's records atomically per revision. This is suitable for the initial bounded kitchen dataset; incremental per-record writes can replace it as usage grows.
- Use **Your kitchen → Delete account** to download a personal kitchen backup and confirm deletion using the current password. Account deletion removes the personal kitchen, its calendar link and invites, all sessions, and the user’s memberships. Kitchens owned by other accounts keep their records and calendar links.

## Shared kitchens

Open your account menu, choose **Kitchens**, and create an invite link from your own kitchen. Send the link directly to the person you want to invite. The first signed-in account that accepts it joins the kitchen. Links expire after 48 hours, and the owner can cancel an unused link.

Use **Kitchens** to switch between your own kitchen and kitchens you’ve joined. Members can read and edit the saved pantry, recipes, meal plan, cooking records, and shopping list. Only the owner can manage access and calendar subscriptions. **Remove access** blocks the member’s future online reads and writes. Offline devices learn about the removal when they reconnect.

Apply the shared-kitchens migration before deploying this version.

## Email verification and password recovery

Set `RESEND_API_KEY` and `AUTH_EMAIL_FROM` with a verified Resend sender to enable the “Forgot your password?” link. This sends the reset link to the account email, opens a password-reset form, and revokes existing sessions after reset. Without these values, the app hides the recovery link. See [Better Auth email/password](https://better-auth.com/docs/authentication/email-password) and [Resend email API](https://resend.com/docs/api-reference/emails/send-email).

A configured Resend sender also enables verification emails for new accounts and adds a verification link in **Your kitchen** for existing users. Set `AUTH_VERIFY_EMAIL=false` to opt out. After deploying and testing both email flows with an inbox you control, set `AUTH_REQUIRE_VERIFIED_EMAIL=true` in production and redeploy. Unverified users receive a verification link when they try to sign in. Enforcement applies to new sign-ins and existing sessions continue until they expire or the user signs out. No database migration is needed for these account settings.

## Checks

```powershell
pnpm db:validate
pnpm check
pnpm test
pnpm build
```

Tests cover ingredient quantities and conversions, validation boundaries, invalid recipe references, private cache scoping, conflict handling, concurrent saves, and offline persistence. Run `node scripts/test-account-isolation.mjs` with `PANTRY_TEST_ORIGIN` pointing at a running loopback app backed by a disposable migrated PostgreSQL database with mail disabled. It creates two throwaway accounts and checks kitchen separation, stale-tab requests, calendar link revocation, and session revocation. Production mail delivery still needs a real sender smoke test. `pnpm db:studio` opens Prisma Studio against the configured database.

Browser source remains under `dist/` from the original prototype. `scripts/prepare-public.mjs` copies it into Next.js static assets before development and builds. Restart `pnpm dev` after changing these browser source files. The original standalone `server.mjs` is no longer the application server.

Sample photography is served from Unsplash; fonts and photos need a network connection.

## Checking off meals

Pantry quantities support cans, jars, bottles, bags, boxes, packages, cloves, slices, individual items, pounds, ounces, grams, kilograms, and volume units. Packaged items can include an optional size (for example, two 400 g cans). Recipe calculations use that size to convert package quantities to weight or volume. Without a size, a can remains a can and is not assumed to contain a particular weight. Apply the pantry-packages migration for these fields.

Choose **Mark as cooked** on a planned meal or from a recipe, or **Log a cooked meal** in Calendar. Confirm the cook date, servings, and what you actually used. Enter zero to skip an ingredient. Scheduling a meal does not deduct stock. Confirming a cook deducts only compatible amounts you have; the preview shows what's missing. Made meals are excluded from the shopping calculation.

In **Calendar → Meals you’ve cooked**, each recipe shows its most recent cooking date and how many times it was made. Sort the summary newest or oldest first. Individual entries remain visible in the calendar and the recent cooking log.

Each new cooking record stores its ingredient snapshot and actual deductions. Editing notes or the date never deducts again; changing servings or correcting ingredient amounts recalculates the effect. Undo restores the quantities deducted. Earlier records without deduction data aren't applied retroactively; their edit form offers an explicit option to update the pantry.

## Use what I have

Open **Use what I have** from Recipes or My pantry to see what you can make now and what needs just one or two ingredients. Suggestions use the recipe's listed servings and skip items past their best-before date. Mark an item **Use soon** in its pantry edit form to prioritize recipes that use it. Apply the additive pantry-use-soon migration before deploying this version.

## Shop by grocery aisle

The Shopping list groups meal-plan ingredients and extras by aisle. It uses your pantry categories where possible, and recognizes common grocery items without requiring you to categorize each one. Choose an aisle explicitly when adding an extra if you want to override the suggestion. Checked items still use **Put checked items away**. The aisle headings also appear in print. Apply the additive grocery-aisles migration before deploying.

## Scan pantry barcodes

In **My pantry**, use **Scan to add** or **Scan to remove**. Start the camera and grant permission, or type the UPC/EAN digits manually. If an eight-digit number is valid as both EAN-8 and UPC-E, choose the format or scan it with the camera. Confirm the quantity and storage location on additions. Removals list only pantry entries linked to the scanned code, and you choose the location and amount before confirming. To link existing stock, open the item with **Edit** and enter its retail barcode.

The first time you add a code, enter its product details. The app remembers these in your own kitchen, even if you use up or remove every package. It does not contact an external product catalog or transmit camera frames. A web camera requires a secure origin (HTTPS, or localhost for testing). Apply the additive pantry-barcodes migration before deploying.

## Suggest dinners for a week

Open **Meal planner**, choose a week, and select **Suggest dinners**. The planner suggests up to three saved recipes for upcoming, empty dinner slots. It prioritizes available **Use Soon** ingredients, accounts for meals already planned that week, and uses each recipe’s listed servings. Include or swap each dinner, review the grocery changes, and add the selected meals to the plan. Existing dinners stay in place.

## Google Calendar and Apple Calendar

On the Calendar screen, choose **Connect a calendar** while signed in. Create a private subscription link, then in Google Calendar on the web choose **Other calendars → + → From URL**, paste the link, and add it. Apple Calendar also supports subscription URLs and the `webcal:` link. See [Google's subscription instructions](https://support.google.com/calendar/answer/37100?hl=en).

Planned meals appear as all-day events with meal type, name, and servings. A made meal gets a check mark; removed plans disappear on the next refresh. The feed follows saved cloud data, so local changes must finish syncing. This is a read-only calendar subscription, not Google OAuth or two-way editing. Refresh timing is controlled by the calendar provider and is not instant. No Google API keys are needed.

Each link is signed for one kitchen and can be replaced or disabled in the app. Anyone possessing the link can read its planned meals; pantry inventory and private notes are excluded. Changing `BETTER_AUTH_SECRET` invalidates existing links. Google and Apple must be able to fetch the deployed feed URL without Vercel's deployment-protection login. Do not disable app sign-in; user kitchen APIs remain session-protected. A localhost URL cannot be fetched by a calendar provider. Apply the calendar-feed migration before deploying this version.

## Scan grocery receipts

In My pantry, choose **Scan Receipt**, take a photo or choose a receipt image, then review the recognized items. The English OCR engine, worker and language model are downloaded from the app's own origin on first use. Images and raw receipt text stay in the browser; only reviewed pantry entries are saved. Edit names, quantities, units, categories and storage locations or uncheck non-grocery items. You may also paste receipt text or manually add a row. OCR can misread abbreviated products, prices and counts, so no items are imported before confirmation. Receipt scanning does not modify shopping-list checkoffs, and existing barcoded/dated/packaged stock is not automatically combined. No external OCR service, API key or database migration is required.