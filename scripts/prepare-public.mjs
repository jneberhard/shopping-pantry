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


await mkdir('public/ocr/core',{recursive:true});
await mkdir('public/ocr/lang',{recursive:true});
await mkdir('public/ocr/licenses',{recursive:true});
await cp('scripts/receipt-ocr.mjs','public/ocr/receipt-ocr.js');
for(const file of ['tesseract.esm.min.js','worker.min.js'])await cp('node_modules/tesseract.js/dist/'+file,'public/ocr/'+file);
for(const variant of ['lstm','simd-lstm','relaxedsimd-lstm']){
  const base='tesseract-core-'+variant;
  for(const extension of ['.wasm.js','.wasm'])await cp('node_modules/tesseract.js-core/'+base+extension,'public/ocr/core/'+base+extension);
}
await cp('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz','public/ocr/lang/eng.traineddata.gz');
await cp('node_modules/tesseract.js/LICENSE.md','public/ocr/licenses/tesseract-js.txt');
await cp('node_modules/tesseract.js/dist/worker.min.js.LICENSE.txt','public/ocr/licenses/worker.txt');
await cp('node_modules/tesseract.js/dist/tesseract.min.js.LICENSE.txt','public/ocr/licenses/browser.txt');
await cp('node_modules/tesseract.js-core/LICENSE','public/ocr/licenses/tesseract-core.txt');
await writeFile('public/ocr/licenses/english-model.txt','English recognition model from https://github.com/tesseract-ocr/tessdata_best, integerized for Tesseract.js; Apache-2.0. See tesseract-core.txt for the license.\\n');

const offlineAssets = [
  '/offline-shopping.html', '/app.js', '/sync.js', '/shopping-offline.js',
  '/receipt.js', '/recipe-scan.js', '/logic.js', '/seed.js', '/units.js', '/barcodes.js', '/grocery-aisles.js',
  '/recommendations.js', '/weekly-planner.js', '/purchases.js', '/cooking.js',
  '/style.css', '/sync.css', '/icon.svg', '/manifest.webmanifest',
];
const workerTemplate = await readFile('scripts/service-worker.js', 'utf8');
const offlineVersion = createHash('sha256').update(workerTemplate);
for (const asset of offlineAssets) offlineVersion.update(await readFile('public' + asset));
await writeFile('public/service-worker.js', workerTemplate
  .replace('__OFFLINE_VERSION__', offlineVersion.digest('hex').slice(0, 16))
  .replace('__OFFLINE_ASSETS__', JSON.stringify(offlineAssets)));
