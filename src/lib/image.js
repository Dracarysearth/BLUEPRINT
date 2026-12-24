import { MAX_UPLOAD_BYTES } from './upload.js';

// Browser-only helpers for the logo: shrink the chosen photo to a square JPEG, then upload it.
const LOGO_SIZE = 256;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const QUALITIES = [0.88, 0.8, 0.7, 0.55, 0.4];

const toBlob = (canvas, quality) => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

/** Centres the picture, crops it to a square and encodes a JPEG of at most 256 x 256 pixels. */
export async function preparePhoto(file) {
  if (!file || !String(file.type).startsWith('image/')) throw new Error('Please choose an image file.');
  if (file.size > MAX_FILE_BYTES) throw new Error('This image is too large. Choose one under 20 MB.');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This image could not be read. Try a PNG or JPG.');
  }
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    const size = Math.min(side, LOGO_SIZE);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, size, size);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
    for (const quality of QUALITIES) {
      const blob = await toBlob(canvas, quality);
      if (blob && blob.size <= MAX_UPLOAD_BYTES - 1024) return blob;
    }
  } finally {
    bitmap.close?.();
  }
  throw new Error('This picture is too large to use. Choose a smaller or simpler one.');
}

/** Uploads the prepared picture and returns its public https address. */
export async function uploadLogo(blob) {
  let response;
  try {
    response = await fetch('/api/upload-logo', { method: 'POST', headers: { 'content-type': blob.type || 'image/jpeg' }, body: blob });
  } catch {
    throw new Error('The picture could not be uploaded. Check your connection and try again.');
  }
  let data = null;
  try { data = await response.json(); } catch { data = null; }
  if (!response.ok || !data?.url) throw new Error(data?.error || 'The picture could not be uploaded. Please try again.');
  return data.url;
}
