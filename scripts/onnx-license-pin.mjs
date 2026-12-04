import assert from "node:assert/strict";
import {createHash} from "node:crypto";
export const onnxLicensePin=Object.freeze({
 version:"1.22.0-dev.20250409-89f8206ba4",
 revision:"89f8206ba4f1c22c39e0297fb55272e8ce8cd7d0",
 publisher:"microsoft/onnxruntime",
 archive:"intel/onnxruntime",
 blobs:Object.freeze({
  LICENSE:"48bc6bb4996ac924359e8e28b9ae88970e5ed3fc",
  "ThirdPartyNotices.txt":"7b2bbdd2094d14e40338c7645b25a78ae8cd5364"
 })
});
export function gitBlobSha(bytes){
 return createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
}
export function verifyPinnedNotice(bytes,expected){
 assert.match(expected,/^[a-f0-9]{40}$/);
 assert.equal(gitBlobSha(bytes),expected,"Pinned notice blob mismatch");
 return bytes;
}
export function verifyOnnxVersion(version,gitHead){
 assert.equal(version,onnxLicensePin.version,"New runtime version requires separate notice review");
 if(gitHead)assert.equal(gitHead,onnxLicensePin.revision,"Package source revision mismatch");
}
