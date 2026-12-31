import type { Metadata } from 'next';
import FooterLinks from '../footer-links';
import InvitePanel from './panel';
import styles from './join.module.css';

export const metadata: Metadata = { title: 'Join a kitchen | Stock & Simmer' };

export default function JoinPage() {
  return (
    <main className={styles.page}>
      <a className={styles.brand} href="/"><img src="/icon.svg" width="36" height="36" alt="" />Stock &amp; Simmer</a>
      <InvitePanel />
      <footer className={styles.footer}><FooterLinks /></footer>
    </main>
  );
}
