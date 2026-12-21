import {BrowserMultiFormatOneDReader} from '@zxing/browser';
import {BarcodeFormat,DecodeHintType} from '@zxing/library';
import {barcodeKey} from '../dist/barcodes.js';

const formats=[BarcodeFormat.UPC_A,BarcodeFormat.UPC_E,BarcodeFormat.EAN_8,BarcodeFormat.EAN_13,BarcodeFormat.ITF];

// Camera frames are decoded in memory. This module never uploads them.
export function scanRetailBarcode(video,onCode){
  let stream,controls,cancelled=false;
  const stop=()=>{
    cancelled=true;
    stream?.getTracks().forEach(track=>track.stop());
    if(controls)Promise.resolve(controls.stop()).catch(()=>{});
    video.srcObject=null;
  };
  const started=(async()=>{
    if(!globalThis.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw Error('Camera access is unavailable here. Enter the barcode digits instead.');
    try{
      stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
      if(cancelled){stop();return;}
      const reader=new BrowserMultiFormatOneDReader(new Map([[DecodeHintType.POSSIBLE_FORMATS,formats]]),{delayBetweenScanAttempts:180});
      controls=await reader.decodeFromStream(stream,video,result=>{
        if(cancelled||!result||!formats.includes(result.getBarcodeFormat()))return;
        const decoded=String(result.getText());
        if(result.getBarcodeFormat()===BarcodeFormat.ITF&&decoded.length!==14)return;
        const code=barcodeKey(decoded,BarcodeFormat[result.getBarcodeFormat()]);
        if(code){stop();onCode(code);}
      });
      if(cancelled)stop();
    }catch(error){if(!cancelled){stop();throw error;}}
  })();
  return {stop,started};
}
