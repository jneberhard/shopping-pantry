import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Legal | Stock & Simmer' };

export default function LegalPage() {
  return (
    <article>
      <h1>Legal</h1>
      <p>These terms apply to your use of Stock &amp; Simmer, a tool for keeping track of groceries, recipes, and meal plans.</p>

      <h2>Your account and content</h2>
      <p>Keep your sign-in details private and use an email address you control. You retain any rights you have in the recipes, notes, and other content you add. Only add content you have permission to use. By adding it, you allow Stock &amp; Simmer to store and display it as needed to provide the service and to share kitchen content with people you invite and planned meals through calendar subscriptions you enable.</p>

      <h2>Acceptable use</h2>
      <p>Use the site lawfully. Do not access someone else’s account without permission, interfere with the service, or upload content that infringes others’ rights.</p>

      <h2>Using the planner</h2>
      <p>Check ingredient information, quantities, allergens, and food safety before relying on a recipe or shopping list. Keep a backup of anything you need to preserve. Sync and calendar updates depend on network access and, for calendar subscriptions, when your calendar provider refreshes the feed.</p>

      <h2>Related policy</h2>
      <p>The <a href="/privacy">Privacy &amp; Security policy</a> explains how the site handles account and kitchen information and how you can manage it.</p>
    </article>
  );
}
