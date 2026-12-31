import { headers } from 'next/headers';
import Script from 'next/script';

export default async function Kitchen() {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <>
      <div id="app"><div style={{ padding: 40, color: '#254c3b' }}>Opening your kitchen…</div></div>
      <dialog id="modal" />
      <div id="toast" role="status" />
      <Script type="module" src="/app.js" strategy="afterInteractive" nonce={nonce} />
    </>
  );
}
