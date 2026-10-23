import { parseIdCardText, type IdFields } from './parseIdText';

/**
 * Reads the text on a photo of an ID in the member's own browser (Tesseract compiled to WebAssembly).
 * The photo is never sent anywhere for this: only the recognition engine and its English language data
 * are downloaded the first time, and both are loaded on demand so other pages never pay for them.
 */
export async function recognizeIdText(image: Blob, onProgress?: (fraction: number) => void): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    logger: (message) => {
      if (message.status === 'recognizing text') onProgress?.(message.progress);
    },
  });
  try {
    const { data } = await worker.recognize(image);
    return data.text;
  } finally {
    await worker.terminate();
  }
}

/** Fields found on the ID; anything it could not read is null. Rejects only when recognition itself fails. */
export async function extractIdFields(image: Blob, onProgress?: (fraction: number) => void): Promise<IdFields> {
  return parseIdCardText(await recognizeIdText(image, onProgress));
}
