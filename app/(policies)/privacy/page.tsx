import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Privacy & Security | Stock & Simmer' };

export default function PrivacyPage() {
  return (
    <article>
      <h1>Privacy &amp; Security</h1>
      <p>Stock &amp; Simmer stores the information you enter so you can manage your pantry, plan meals, and sync your kitchen across devices.</p>

      <h2>Information we use</h2>
      <p>When you create an account, we store your name, email address, and a hash of your password. Signed-in kitchens store the pantry, recipes, meal plans, shopping items, cooking notes, and products you choose to save. The sign-in system uses a session cookie, IP address, and browser information to manage sessions and limit abusive requests.</p>
      <p>Guest kitchens are stored in the current browser. When you sign in, the app keeps a local copy of your kitchen to open your shopping list offline and save changes until they can sync. Barcode scanning uses the camera with your permission. Receipt recognition processes the selected image and extracted text on your device; only pantry items you confirm are saved and synced. Receipt and recipe page images are not uploaded or stored by Stock &amp; Simmer. Recipe recognition also runs on your device. Reviewed recipes saved in a signed-in kitchen sync with your account. If you explicitly publish a recipe to the shared library, its recipe fields are visible to other signed-in users, who may keep their own copies even if you unpublish it. Private kitchen data and raw scans are not published. The app processes camera frames on your device and saves barcode details only when you choose to include them in your kitchen.</p>

      <h2>Shared kitchens</h2>
      <p>A kitchen owner can invite other accounts to view and edit that kitchen’s saved pantry, recipes, meal plans, shopping list, and cooking history. The owner can see members’ account names and email addresses and can remove their access. Removing a member blocks further online access. A device that is offline cannot learn about the removal until it reconnects.</p>

      <h2>Service providers and calendar sharing</h2>
      <p>Vercel hosts the site and Neon hosts the account and kitchen database. When account emails are enabled, Resend delivers verification and password reset emails. The site also requests fonts from Google Fonts and sample images from Unsplash. These requests expose ordinary connection information, such as your IP address, to those providers.</p>
      <p>Calendar subscriptions are optional. Anyone with your subscription link can read your scheduled meals, including meal names, dates, and servings. Replace or disable the link in the app to stop future access through it. Your calendar provider may retain events it has already imported.</p>

      <h2>Security and your choices</h2>
      <p>The site uses HTTPS, limits repeated sign-in attempts, and checks that the signed-in account owns the kitchen or is a current member before serving or accepting its saved data. When password recovery is available, a successful reset ends existing sessions.</p>
      <p>Use <strong>Your kitchen</strong> to download a backup, manage your saved data, or sign out and clear local data on a shared browser. You can also download your personal kitchen and delete your account there. Deleting your account removes the personal kitchen you own, closes its calendar links, revokes your sessions, and ends your memberships. Kitchens you joined keep the edits you already saved there.</p>
    </article>
  );
}
