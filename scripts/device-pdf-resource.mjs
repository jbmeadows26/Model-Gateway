// Resource envelope for the exact #84 PDF candidate. Limits are provisional,
// and computed byte floors are not measured process peaks or device fit.
export const PDF_RESOURCE_LIMITS=Object.freeze({bytes:16*1024*1024,pages:100,spans:20000,characters:1000000,deadlineMs:30000,rasterPixels:1048576,rasterSide:1024,maxEmbeddedImagePixels:4194304});
const pos=n=>Number.isSafeInteger(n)&&n>0;
export function pdfResourceEnvelope({inputBytes,pages,spans,characters,width,height,embeddedImagePixels,parserPeakBytes=null}={}){
 const l=PDF_RESOURCE_LIMITS;
 if(!pos(inputBytes)||inputBytes>l.bytes||!pos(pages)||pages>l.pages||!Number.isSafeInteger(spans)||spans<0||spans>l.spans||!Number.isSafeInteger(characters)||characters<0||characters>l.characters)throw Error('PDF resource envelope exceeded.');
 if(!pos(width)||!pos(height)||width>l.rasterSide||height>l.rasterSide||width*height>l.rasterPixels||!Number.isSafeInteger(embeddedImagePixels)||embeddedImagePixels<0||embeddedImagePixels>l.maxEmbeddedImagePixels)throw Error('PDF raster resource envelope exceeded.');
 // At least the input copy, UTF-16 characters and one RGBA raster/image buffer.
 // This excludes JS objects, decoder, parser and other allocations.
 const accountedBytes=inputBytes+2*characters+4*width*height+4*embeddedImagePixels;
 if(parserPeakBytes!==null&&(!pos(parserPeakBytes)||parserPeakBytes<accountedBytes))throw Error('Invalid measured parser peak.');
 return Object.freeze({accountedBytes,parserPeakBytes,memoryBudgetBytes:null,mode:'sequential-only',deadlineMs:l.deadlineMs,physicalDeviceVerified:false});
}
