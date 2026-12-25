// A player's own photo as their profile icon: what may be picked, the crop,
// and the small JPEG that is sent. The server decides again
// (backend/auth/profile_photos.py) and the owner looks at it before others.
//
// The picked file never leaves the phone. Only the 256 x 256 crop does.

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const PHOTO_FILE_MAX = 10 * 1024 * 1024;
export const PHOTO_SIDE = 256;
export const PHOTO_BYTES_MAX = 40_000;
const ZOOM_MAX = 4;

// The sentence to show, in English (the caller translates it), or ''.
export function fileProblem(file) {
  if (!PHOTO_TYPES.includes(file?.type)) return 'Choose a JPG, PNG or WebP photo.';
  if (file.size > PHOTO_FILE_MAX) return 'That photo is over 10 MB. Choose a smaller one.';
  return '';
}

export function sizeProblem(width, height) {
  return Math.min(width, height) < PHOTO_SIDE
    ? 'That photo is too small. It needs at least 256 × 256 pixels.' : '';
}

// The square of the photo that is kept: `x` and `y` are its centre, in the
// photo's own pixels. It never leaves the photo, and never gets so small
// that the result would be stretched.
export function cropSquare({ width, height, zoom = 1, x = width / 2, y = height / 2 }) {
  const short = Math.min(width, height);
  const most = Math.max(1, Math.min(ZOOM_MAX, short / PHOTO_SIDE));
  const used = Math.min(most, Math.max(1, zoom));
  const side = short / used;
  const keep = (centre, length) => Math.min(length - side / 2, Math.max(side / 2, centre));
  const cx = keep(x, width);
  const cy = keep(y, height);
  return { x: cx, y: cy, zoom: used, most, side, left: cx - side / 2, top: cy - side / 2 };
}

const asBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

const asJpeg = (canvas, quality) => new Promise((resolve) => {
  canvas.toBlob(resolve, 'image/jpeg', quality);
});

// Draws `file` on `canvas` (already PHOTO_SIDE square) and lets the player
// drag it, or move it with the arrow keys. Throws a sentence when the photo
// cannot be used.
export async function openCrop(file, canvas) {
  const wrong = fileProblem(file);
  if (wrong) throw new Error(wrong);
  let photo;
  try {
    photo = await createImageBitmap(file);
  } catch {
    throw new Error('That photo could not be read. Choose another one.');
  }
  const { width, height } = photo;
  const small = sizeProblem(width, height);
  if (small) { photo.close(); throw new Error(small); }

  let at = cropSquare({ width, height });
  const draw = (next) => {
    at = cropSquare({ width, height, ...at, ...next });
    const pen = canvas.getContext('2d');
    // a PNG may be see-through, and a JPEG would make that black
    pen.fillStyle = '#fff';
    pen.fillRect(0, 0, PHOTO_SIDE, PHOTO_SIDE);
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(photo, at.left, at.top, at.side, at.side, 0, 0, PHOTO_SIDE, PHOTO_SIDE);
  };
  draw({});

  let held = null;
  canvas.onpointerdown = (event) => {
    held = { px: event.clientX, py: event.clientY, x: at.x, y: at.y };
    canvas.setPointerCapture?.(event.pointerId);
  };
  canvas.onpointermove = (event) => {
    if (!held) return;
    const scale = at.side / (canvas.getBoundingClientRect().width || PHOTO_SIDE);
    draw({ x: held.x - (event.clientX - held.px) * scale, y: held.y - (event.clientY - held.py) * scale });
  };
  canvas.onpointerup = () => { held = null; };
  canvas.onpointercancel = canvas.onpointerup;
  canvas.onkeydown = (event) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    draw({ x: at.x + step[0] * at.side / 20, y: at.y + step[1] * at.side / 20 });
  };

  return {
    most: at.most,
    zoom: (value) => draw({ zoom: value }),
    close: () => photo.close(),
    // the crop as base64, at the best quality that fits
    async encode() {
      for (const quality of [0.85, 0.75, 0.65, 0.5, 0.35, 0.2]) {
        const blob = await asJpeg(canvas, quality);
        if (blob && blob.size <= PHOTO_BYTES_MAX) return asBase64(blob);
      }
      throw new Error('That photo is too large.');
    },
  };
}
