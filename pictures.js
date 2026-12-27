// Preparing pictures in the browser before they're sent: made smaller, saved as WebP (JPEG
// if the browser can't) and turned into text for the publishing functions. Used by the
// editor (portraits, encounter pictures, location maps), Manage regions (maps) and the
// history upload (toBase64).

const Pictures = (() => {
  function toBlob(canvas, type, quality) {
    return new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), type, quality));
  }

  function draw(bmp, width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, width, height);
    return canvas;
  }

  // Returns { fit } (a blob within the limit) or { smallest } (the smallest blob tried).
  async function encodeUnder(canvas, limit, qualities) {
    let last;
    for (const q of qualities) {
      last = await toBlob(canvas, 'image/webp', q);
      if (last.type !== 'image/webp') last = await toBlob(canvas, 'image/jpeg', q);
      if (last.size <= limit) return { fit: last };
    }
    return { smallest: last };
  }

  // Draw the picture at scale, making it smaller until it fits the byte limit at one of the
  // qualities. onStep(width, height) (optional) hears each size tried.
  async function shrinkToFit(bmp, scale, limit, qualities, onStep) {
    for (;;) {
      const width = Math.max(1, Math.round(bmp.width * scale));
      const height = Math.max(1, Math.round(bmp.height * scale));
      if (onStep) await onStep(width, height);
      const { fit, smallest } = await encodeUnder(draw(bmp, width, height), limit, qualities);
      if (fit) return { blob: fit, width, height };
      if (width * height < 10_000) throw new Error('cannot fit');
      // file size goes roughly with the number of pixels: jump close to the size that fits
      scale *= Math.min(0.9, Math.sqrt(limit / smallest.size) * 0.95);
    }
  }

  const extOf = (type) => ({ 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif' }[type]);

  function toBase64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1] || '');
      r.onerror = () => reject(new Error('Could not read the file'));
      r.readAsDataURL(blob);
    });
  }

  // A small picture ready to publish, at most longest pixels on its longest side:
  // { data (base64), ext, preview (object URL) }
  async function small(file, longest, quality) {
    const bmp = await createImageBitmap(file);
    try {
      const { blob } = await shrinkToFit(bmp, Math.min(1, longest / Math.max(bmp.width, bmp.height)), Infinity, [quality]);
      return { data: await toBase64(blob), ext: extOf(blob.type), preview: URL.createObjectURL(blob) };
    } finally {
      bmp.close();
    }
  }

  return { shrinkToFit, extOf, toBase64, small };
})();
