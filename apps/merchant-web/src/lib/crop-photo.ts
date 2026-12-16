/** Under the 4 MB that the web server passes on, with room for the form around the file. */
const MAX_BYTES = 3_900_000;
/** The API keeps nothing larger. */
const MAX_EDGE = 2048;

export interface CropArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

const toJpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Photo could not be encoded'))),
      'image/jpeg',
      quality,
    ),
  );

/** The chosen part of a photo as a JPEG that is small enough to upload. */
export async function cropPhoto(url: string, area: CropArea): Promise<Blob> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const scale = Math.min(1, MAX_EDGE / Math.max(area.width, area.height));
  const canvas = document.createElement('canvas');
  const width = Math.max(1, Math.round(area.width * scale));
  const height = Math.max(1, Math.round(area.height * scale));
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  // JPEG has no transparency; without this, see-through parts turn black.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, area.x, area.y, area.width, area.height, 0, 0, width, height);
  for (const quality of [0.9, 0.75, 0.6]) {
    const blob = await toJpeg(canvas, quality);
    if (blob.size <= MAX_BYTES) return blob;
  }
  return toJpeg(canvas, 0.4);
}
