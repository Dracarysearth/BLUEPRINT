// Browser-only helper: turns a chosen photo into a tiny square JPEG data URL that is small enough to travel inside
// the token's metadata link (the launch accepts a link of at most 2048 characters). The picture is centred,
// cropped to a square and shrunk until it fits, so very detailed photos become small, simple logos.
const ATTEMPTS = [[64, 0.55], [56, 0.5], [48, 0.5], [40, 0.45], [32, 0.5], [32, 0.4], [24, 0.4]];
const MAX_CHARACTERS = 900;
const MAX_FILE_BYTES = 15 * 1024 * 1024;

export async function photoToTinyLogo(file) {
  if (!file || !String(file.type).startsWith('image/')) throw new Error('Please choose an image file.');
  if (file.size > MAX_FILE_BYTES) throw new Error('This image is too large. Choose one under 15 MB.');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This image could not be read. Try a PNG or JPG.');
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - side) / 2;
  const sy = (bitmap.height - side) / 2;
  try {
    for (const [size, quality] of ATTEMPTS) {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext('2d');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, size, size);
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (/^data:image\/jpeg;base64,/.test(dataUrl) && dataUrl.length <= MAX_CHARACTERS) return dataUrl;
    }
  } finally {
    bitmap.close?.();
  }
  throw new Error('This picture is too detailed to shrink into a logo. Choose a simpler picture, or use a link instead.');
}
