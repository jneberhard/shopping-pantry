import type { Metadata } from 'next';
import { connection } from 'next/server';
export const metadata: Metadata = {
  title: 'Stock & Simmer — Your kitchen, connected',
  description: 'Pantry, recipes, meal plans, shopping lists, and cooking history. Together in one kitchen.',
  manifest: '/manifest.webmanifest', icons: {icon:'/icon.svg'},
};
export default async function Layout({children}:{children:React.ReactNode}) {
  // Each page needs a fresh nonce from the incoming request.
  await connection();
  return <html lang="en"><head><link rel="stylesheet" href="/style.css"/><link rel="stylesheet" href="/calendar.css"/><link rel="stylesheet" href="/sync.css"/><link rel="stylesheet" href="/login.css"/><link rel="stylesheet" href="/cooking.css"/></head><body>{children}</body></html>;
}
