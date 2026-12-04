// Verify the exact bytes returned to a consumer, not just cache presence.
// Expected digests must originate from a trusted, release-bound manifest.
export async function verifiedArtifact(response, expected) {
  if (!expected || !Number.isSafeInteger(expected.size) || expected.size < 1 ||
      !['sha256', 'git-sha1'].includes(expected.kind) ||
      !(expected.kind === 'sha256' ? /^[a-f0-9]{64}$/ : /^[a-f0-9]{40}$/).test(expected.hash)) {
    throw new Error('Invalid trusted artifact metadata');
  }
  if (!response || response.status !== 200 || response.type === 'opaque') {
    throw new Error('Missing or unreadable cached artifact');
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== expected.size) throw new Error('Artifact size mismatch');
  const git = expected.kind === 'git-sha1';
  const input = git ? await new Blob([new TextEncoder().encode('blob ' + bytes.byteLength + '\0'), bytes]).arrayBuffer() : bytes;
  const digest = await crypto.subtle.digest(git ? 'SHA-1' : 'SHA-256', input);
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  if (hex !== expected.hash) throw new Error('Artifact digest mismatch');
  return new Response(bytes, {status: 200, headers: response.headers});
}
