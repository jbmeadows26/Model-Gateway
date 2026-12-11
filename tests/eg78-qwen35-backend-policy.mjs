export function assertBackendArtifact(file,backend){
 if(typeof file!=='string'||!file.endsWith('.litertlm')||/(^|[-_.])(google_tensor|intel|qualcomm|mediatek|npu)([-_.]|$)/i.test(file)||/-web\.litertlm$/i.test(file))throw Error('Unsupported web artifact');
 if(!['GPU','GPU_ARTISAN'].includes(backend))throw Error('Unsupported explicit backend');
 if(/-gpu\.litertlm$/i.test(file)!==(backend==='GPU_ARTISAN'))throw Error('Artifact/backend mismatch');
 return true;
}
