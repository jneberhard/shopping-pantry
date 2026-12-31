import FooterLinks from '../footer-links';
import styles from './policy.module.css';

export default function PolicyLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <a href="/" className={styles.brand}>
          <img src="/icon.svg" width="36" height="36" alt="" />
          Stock &amp; Simmer
        </a>
        <a href="/" className={styles.back}>Back to your kitchen</a>
      </header>
      <main className={styles.content}>{children}</main>
      <footer className={styles.footer}>
        <FooterLinks />
      </footer>
    </div>
  );
}
