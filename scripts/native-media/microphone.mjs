// Isolated native media lifecycle; no inference, network, persistence or workspace wiring.
// All limits are provisional admission limits, not model/device qualification.
export const captureLimits = Object.freeze({maxMs: 30000, maxBytes: 4 * 1024 * 1024});
const recorded = new WeakSet();
export const isLocalRecording = blob => recorded.has(blob);
const formats = ['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'];
const stopTracks = stream => { for (const track of stream?.getTracks() ?? []) track.stop(); };
const abortError = () => new DOMException('Capture cancelled','AbortError');

export function microphoneSupport(env = globalThis) {
  const Recorder = env.MediaRecorder;
  const supported = Boolean(env.isSecureContext && env.navigator?.mediaDevices?.getUserMedia && Recorder?.isTypeSupported);
  return {supported, formats: supported ? formats.filter(type => Recorder.isTypeSupported(type)) : []};
}

// Invoke from an explicit user gesture. The caller owns the AbortController and
// must abort on unmount. A cancelled pending permission request cannot be closed
// by script; any stream returned later is immediately released.
export async function startMicrophone({consent, signal, env = globalThis} = {}) {
  if (consent !== true) throw new Error('Explicit microphone consent required');
  if (!signal || typeof signal.addEventListener !== 'function') throw new Error('AbortSignal required');
  if (signal.aborted) throw abortError();
  if (env.document?.visibilityState !== 'visible') throw new Error('Visible document required');
  const support = microphoneSupport(env);
  if (!support.supported || !support.formats.length) throw new Error('Supported local recording format unavailable');
  const request = env.navigator.mediaDevices.getUserMedia({audio:true,video:false});
  let rejectPending;
  const cancelled = new Promise((_,reject) => { rejectPending = reject; });
  const cancelPending = () => rejectPending(abortError());
  const hiddenPending = () => { if (env.document.visibilityState !== 'visible') cancelPending(); };
  signal.addEventListener('abort',cancelPending,{once:true});
  env.document.addEventListener('visibilitychange',hiddenPending);
  env.addEventListener?.('pagehide',cancelPending,{once:true});
  let stream;
  try { stream = await Promise.race([request,cancelled]); }
  catch (error) { request.then(stopTracks,()=>{}); throw error; }
  finally {
    signal.removeEventListener('abort',cancelPending);
    env.document.removeEventListener('visibilitychange',hiddenPending);
    env.removeEventListener?.('pagehide',cancelPending);
  }
  if (signal.aborted || env.document.visibilityState !== 'visible') { stopTracks(stream); throw abortError(); }
  let recorder;
  try { recorder = new env.MediaRecorder(stream,{mimeType:support.formats[0]}); }
  catch(error) { stopTracks(stream); throw error; }
  let chunks = [], size = 0, settled = false, stopping = false, durationTimer, stopTimer;
  let resolveResult, rejectResult;
  const result = new Promise((resolve,reject) => { resolveResult=resolve; rejectResult=reject; });
  result.catch(()=>{}); // Caller still observes rejection when awaiting result.
  const tracks = stream.getTracks();
  const cancel = () => finish(abortError());
  const hidden = () => { if (env.document.visibilityState !== 'visible') cancel(); };
  const ended = () => finish(new Error('Microphone permission or track ended'));
  const finish = (error,blob) => {
    if (settled) return;
    settled=true;
    env.clearTimeout(durationTimer); env.clearTimeout(stopTimer);
    signal.removeEventListener('abort',cancel);
    env.document.removeEventListener('visibilitychange',hidden);
    env.removeEventListener?.('pagehide',cancel);
    for (const track of tracks) track.removeEventListener('ended',ended);
    recorder.ondataavailable=null; recorder.onstop=null; recorder.onerror=null;
    try { if (recorder.state !== 'inactive') recorder.stop(); } catch {}
    stopTracks(stream); chunks=[];
    if (error) rejectResult(error); else resolveResult(blob);
  };
  const stop = () => {
    if (settled || stopping) return;
    stopping=true; env.clearTimeout(durationTimer);
    try { recorder.stop(); stopTracks(stream); }
    catch(error) { finish(error); return; }
    if (!settled) stopTimer=env.setTimeout(()=>finish(new Error('Recorder stop timed out')),2000);
  };
  recorder.ondataavailable = event => {
    if (settled || !event.data?.size) return;
    if (event.data.size > captureLimits.maxBytes-size) { finish(new Error('Recording exceeds byte limit')); return; }
    chunks.push(event.data); size+=event.data.size;
  };
  recorder.onerror = () => finish(new Error('Local recording failed'));
  recorder.onstop = () => {
    if (!stopping) { finish(new Error('Unexpected recording stop')); return; }
    if (!size) { finish(new Error('Empty recording')); return; }
    const type=recorder.mimeType || '';
    if (!formats.some(f=>f.split(';')[0]===type.split(';')[0])) { finish(new Error('Unexpected recording format')); return; }
    const blob=new Blob(chunks,{type});recorded.add(blob);finish(null,blob);
  };
  signal.addEventListener('abort',cancel,{once:true});
  env.document.addEventListener('visibilitychange',hidden);
  env.addEventListener?.('pagehide',cancel,{once:true});
  for(const track of tracks) track.addEventListener('ended',ended,{once:true});
  try {
    if (signal.aborted || tracks.length===0 || tracks.some(t=>t.readyState!=='live')) throw abortError();
    recorder.start(250);
    durationTimer=env.setTimeout(stop,captureLimits.maxMs);
  } catch(error) { finish(error); throw error; }
  return Object.freeze({result,stop,cancel});
}
