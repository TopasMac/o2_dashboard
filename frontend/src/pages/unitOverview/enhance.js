// Render previously saved recipes only. New enhancements arrive as files.
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function geometry({ data, width: w, height: h }, angle, lens) {
  if (!angle && !lens) return data;
  const c = Math.cos(angle * Math.PI / 1800), s = Math.sin(angle * Math.PI / 1800);
  const cx = (w - 1) / 2, cy = (h - 1) / 2;
  const fit = (c + Math.abs(s) * Math.max(w / h, h / w)) * (1 + Math.max(0, lens / 100));
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x - cx, v = y - cy;
      const f = (1 + lens / 100 * (u*u + v*v) / (cx*cx + cy*cy || 1)) / fit;
      const xx = clamp(cx + (c*u + s*v)*f, 0, w - 1);
      const yy = clamp(cy + (c*v - s*u)*f, 0, h - 1);
      const i = Math.floor(xx), j = Math.floor(yy), dx = xx - i, dy = yy - j;
      const a = (j*w + i)*4, b = i + 1 < w ? a + 4 : a, step = j + 1 < h ? w*4 : 0;
      for (let k = 0; k < 4; k++) {
        out[(y*w+x)*4+k] = (1-dy)*((1-dx)*data[a+k]+dx*data[b+k])
          + dy*((1-dx)*data[a+step+k]+dx*data[b+step+k]);
      }
    }
  }
  return out;
}

export function adjust(image, settings = {}) {
  const { exposure = 0, contrast = 0, shadows = 0, highlights = 0, warmth = 0,
    vibrance = 0, sharpness = 0, noise = 0, angle = 0, lens = 0 } = settings || {};
  const { width, data } = image;
  const src = geometry(image, angle, lens);
  const out = new Uint8ClampedArray(data.length);
  const stride = width * 4;
  const gain = 2 ** (exposure / 100);
  const curve = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    const scaled = gain * t / (1 + (gain - 1) * t);
    // Anchor black and white, tapering corrections near clipping.
    curve[i] = 255 * (scaled - t) + 4*t*(1-t) *
      (contrast * (t - .5) * 1.5 + shadows * (1-t)**2 + highlights * t*t);
  }
  for (let i = 0; i < src.length; i += 4) {
    const r = src[i], g = src[i+1], b = src[i+2];
    const y = luminance(r,g,b);
    const color = vibrance / 100 * (1 - (Math.max(r,g,b) - Math.min(r,g,b)) / 255);
    const balance = warmth * y * (255 - y) / 24500;
    const shift = curve[Math.round(y)];
    const detail = (noise || sharpness) && i >= stride && i < src.length - stride
      && i % stride && (i+4) % stride;
    for (let k = 0; k < 3; k++) {
      const j = i+k;
      let value = src[j] + shift + color * (src[j] - y) + (1-k) * balance;
      if (detail) {
        const edge = src[j] - (src[j-4]+src[j+4]+src[j-stride]+src[j+stride]) / 4;
        const weight = Math.min(1, Math.abs(edge) / 20);
        value += clamp(edge, -36, 36) * (weight * sharpness - (1-weight) * noise) / 60;
      }
      out[j] = value;
    }
    out[i+3] = src[i+3];
  }
  return out;
}

export async function pixels(blob, limit = Infinity) {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, limit / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } finally { bitmap.close(); }
}

export function draw(canvas, image, settings) {
  canvas.width = image.width;
  canvas.height = image.height;
  const result = settings ? new ImageData(adjust(image, settings), image.width, image.height) : image;
  canvas.getContext('2d').putImageData(result, 0, 0);
}

export async function renderCopy(blob, settings, format = 'image/png') {
  const canvas = document.createElement('canvas');
  draw(canvas, await pixels(blob), settings);
  return new Promise((resolve, reject) => canvas.toBlob(
    result => result ? resolve(result) : reject(new Error('Unable to render photo.')), format, .96));
}
