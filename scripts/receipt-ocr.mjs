// The worker, WebAssembly, and language data are all served from the app's own origin.
import Tesseract from '/ocr/tesseract.esm.min.js';

const maxBytes = 20 * 1024 * 1024;
const abortError = () => new DOMException('Receipt scanning cancelled', 'AbortError');

async function decode(file, signal) {
  if (!(file instanceof Blob) || !file.size || file.size > maxBytes || (file.type && !file.type.startsWith('image/'))) {
    throw new Error('Choose an image under 20 MB.');
  }
  if (signal.aborted) throw abortError();
  const url=URL.createObjectURL(file);
  const image=new Image();
  try {
    image.src=url;
    await image.decode();
    if(signal.aborted)throw abortError();
    if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>80000000)throw new Error('Image dimensions are too large.');
    const scale=Math.min(1,4096/Math.max(image.naturalWidth,image.naturalHeight),Math.sqrt(8000000/(image.naturalWidth*image.naturalHeight)));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const context=canvas.getContext('2d',{alpha:false});
    if(!context)throw new Error('Image processing is unavailable.');
    context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(image,0,0,canvas.width,canvas.height);
    return canvas;
  } finally { URL.revokeObjectURL(url); }
}

export async function recognizeReceipt(file,{signal=new AbortController().signal,onProgress=()=>{},recipe=false}={}) {
  if (signal.aborted) throw abortError();
  let worker,finished=false,timer;
  let rejectInterrupted;
  const interrupted=new Promise((_,reject)=>{rejectInterrupted=reject;});
  const stop=()=>{finished=true;if(worker)void worker.terminate().catch(()=>{});rejectInterrupted(abortError());};
  signal.addEventListener('abort',stop,{once:true});
  const origin=location.origin;
  const work=(async()=>{
    const image=await decode(file,signal);
    if(finished)throw abortError();
    if(!('Worker' in globalThis)||!('WebAssembly' in globalThis))throw new Error('OCR is not supported on this device.');
    worker=await Tesseract.createWorker('eng',1,{
      workerPath:origin+'/ocr/worker.min.js',
      corePath:origin+'/ocr/core',
      langPath:origin+'/ocr/lang',
      workerBlobURL:false,
      gzip:true,
      logger:({status,progress})=>{
        if(!finished)onProgress(status==='recognizing text'?'Reading '+(recipe?'recipe':'receipt')+'. '+Math.round(progress*100)+'%':'Preparing scanner.');
      },
      errorHandler:()=>{rejectInterrupted(new Error('Recognition worker failed.'));}
    });
    if(finished){await worker.terminate();throw abortError();}
    await worker.setParameters({tessedit_pageseg_mode:recipe?Tesseract.PSM.AUTO:Tesseract.PSM.SINGLE_BLOCK,preserve_interword_spaces:'1'});
    const result=await worker.recognize(image);
    return result.data.text;
  })();
  timer=setTimeout(()=>{finished=true;rejectInterrupted(new Error('Receipt scan timed out.'));},120000);
  try { return await Promise.race([work,interrupted]); }
  finally {
    finished=true;clearTimeout(timer);signal.removeEventListener('abort',stop);
    if(worker)await worker.terminate().catch(()=>{});
  }
}
