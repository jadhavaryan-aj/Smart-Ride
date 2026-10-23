import { MAX_DOCUMENT_BYTES } from '@/lib/applications';

/** Phone cameras produce 5–15 MB photos; refuse anything absurd before spending time on it. */
const MAX_INPUT_BYTES = 30 * 1024 * 1024;

const baseName = (name: string) => name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 40) || 'id-photo';

/**
 * Shrinks a photo of an ID to at most 1 MB as a JPEG while keeping it legible (long side up to 1800 px).
 * Re-encoding also drops EXIF metadata such as GPS position. The library is loaded on demand, so it never
 * weighs down the pages that do not upload anything.
 */
export async function compressDocumentPhoto(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) throw new Error('Choose a photo of your ID (JPEG, PNG or WebP).');
  if (file.size === 0) throw new Error('That file looks empty. Please choose another photo.');
  if (file.size > MAX_INPUT_BYTES) throw new Error('That photo is too large. Try taking it again at a lower resolution.');

  const { default: imageCompression } = await import('browser-image-compression');
  const compressed = await imageCompression(file, {
    maxSizeMB: 1,
    maxWidthOrHeight: 1800,
    useWebWorker: true,
    fileType: 'image/jpeg',
    initialQuality: 0.85,
  });
  if (compressed.size > MAX_DOCUMENT_BYTES) throw new Error('We could not make that photo small enough. Try a clearer, closer shot.');
  return new File([compressed], `${baseName(file.name)}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
}
