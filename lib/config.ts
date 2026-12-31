export function cloudConfigured() {
  const {DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL} = process.env;
  if (!DATABASE_URL || DATABASE_URL.includes('YOUR-HOST') || !BETTER_AUTH_SECRET || BETTER_AUTH_SECRET.length<32 || !BETTER_AUTH_URL) return false;
  try {
    const database = new URL(DATABASE_URL);
    const app = new URL(BETTER_AUTH_URL);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(app.hostname);
    return ['postgres:', 'postgresql:'].includes(database.protocol)
      && (app.protocol === 'https:' || (app.protocol === 'http:' && loopback));
  } catch {
    return false;
  }
}
export function recoveryConfigured() { return Boolean(process.env.RESEND_API_KEY?.trim() && process.env.AUTH_EMAIL_FROM?.trim()); }

export function verificationConfigured() { return recoveryConfigured() && process.env.AUTH_VERIFY_EMAIL !== 'false'; }
export function verificationRequired() { return verificationConfigured() && process.env.AUTH_REQUIRE_VERIFIED_EMAIL === 'true'; }
