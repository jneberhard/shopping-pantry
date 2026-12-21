import {cp,mkdir} from 'node:fs/promises';
await mkdir('public',{recursive:true});
await cp('dist','public',{recursive:true,filter:source=>!source.endsWith('index.html')});
const {build}=await import('esbuild');
await build({
  entryPoints:['scripts/barcode-camera.mjs'],outfile:'public/barcode-camera.js',bundle:true,
  minify:true,legalComments:'inline',format:'esm',platform:'browser',target:['es2020','safari15'],
});
await mkdir('public/barcode-licenses',{recursive:true});
for(const name of ['browser','library'])await cp(`node_modules/@zxing/${name}/LICENSE`,`public/barcode-licenses/zxing-${name}.txt`);
