const maxUpload = 128 * 1024 * 1024;
const marker = 'hausin-batches-v1:';
const invalid = () => new Error('Incomplete or mismatched import. Choose the complete reviewed ZIP again.');

// The generator stores the upload ZIPs without compression and puts their byte
// ranges in the outer ZIP comment. Only the tail and one upload are needed at a time.
async function parts(file) {
  if (file.size < 22) return null;
  const tail = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(new DataView(reader.result));
    reader.readAsArrayBuffer(file.slice(-2048));
  });
  for (let pos = tail.byteLength - 22; pos >= 0; pos--) {
    if (tail.getUint32(pos, true) !== 0x06054b50 || tail.getUint16(pos + 20, true) !== tail.byteLength - pos - 22) continue;
    const comment = String.fromCharCode(...new Uint8Array(tail.buffer, pos + 22));
    if (!comment.startsWith(marker)) continue;
    const ranges = JSON.parse(comment.slice(marker.length));
    if (!Array.isArray(ranges) || ranges.length < 2 || ranges.length > 8 || ranges.length !== tail.getUint16(pos + 10, true)) throw invalid();
    let end = 0;
    return ranges.map(([offset, length, digest]) => {
      if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset <= end ||
          length < 1 || length > maxUpload || offset + length > tail.getUint32(pos + 16, true) ||
          !/^[a-f0-9]{64}$/.test(digest)) throw invalid();
      end = offset + length;
      return { zip: file.slice(offset, end), digest };
    });
  }
  return null;
}

export async function transfer(file, header, post, progress) {
  const batches = await parts(file);
  if (!batches) {
    if (file.size > maxUpload) throw new Error('Large imports require a single ZIP generated with automatic batching.');
    const result = await post(file, header);
    if (result.batch) throw invalid();
    return result;
  }
  const digests = batches.map(b => b.digest);
  const preview = header.action === 'preview';
  if (!preview && header.digest !== digests.join('/')) throw invalid();
  let combined, session;
  for (const [i, { zip, digest }] of batches.entries()) {
    const last = i === batches.length - 1;
    progress((preview ? 'Checking' : 'Importing') + ' batch ' + (i + 1) + ' of ' + batches.length + '…');
    const result = await post(zip, preview ? header : {
      ...(last ? header : { action: 'stage' }), session, digest, digests,
    });
    if (!preview) {
      if (last) return result;
      session = result.session;
      if (!session) throw invalid();
      continue;
    }
    if (result.digest !== digest || result.batch?.number !== i + 1 || result.batch.total !== batches.length ||
        !result.context || (combined && (combined.context !== result.context || combined.revision !== result.revision))) throw invalid();
    if (!combined) combined = { ...result, digest: digests.join('/'), photos: [] };
    combined.photos.push(...result.photos);
    for (const change of result.changes || []) {
      if (change.replacement) combined.changes.find(row => row.id === change.id).replacement = change.replacement;
    }
  }
  return combined;
}
