import {createHash} from 'node:crypto';
import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
await mkdir('public',{recursive:true});
await cp('dist','public',{recursive:true,filter:source=>!source.endsWith('index.html')});
const {build}=await import('esbuild');
await build({
  entryPoints:['scripts/barcode-camera.mjs'],outfile:'public/barcode-camera.js',bundle:true,
  minify:true,legalComments:'inline',format:'esm',platform:'browser',target:['es2020','safari15'],
});
await mkdir('public/barcode-licenses',{recursive:true});
for(const name of ['browser','library'])await cp(`node_modules/@zxing/${name}/LICENSE`,`public/barcode-licenses/zxing-${name}.txt`);

const offlineAssets = [
  '/offline-shopping.html', '/app.js', '/sync.js', '/shopping-offline.js',
  '/logic.js', '/seed.js', '/units.js', '/barcodes.js', '/grocery-aisles.js',
  '/recommendations.js', '/weekly-planner.js', '/purchases.js', '/cooking.js',
  '/style.css', '/sync.css', '/icon.svg', '/manifest.webmanifest',
];
const workerTemplate = await readFile('scripts/service-worker.js', 'utf8');
const offlineVersion = createHash('sha256').update(workerTemplate);
for (const asset of offlineAssets) offlineVersion.update(await readFile('public' + asset));
await writeFile('public/service-worker.js', workerTemplate
  .replace('__OFFLINE_VERSION__', offlineVersion.digest('hex').slice(0, 16))
  .replace('__OFFLINE_ASSETS__', JSON.stringify(offlineAssets)));
