/**
 * Share via the device share sheet when available, otherwise copy to the clipboard.
 * Returns how it was shared so the caller can show the right confirmation.
 */
export async function shareText(input: { title: string; text: string; url?: string }): Promise<'shared' | 'copied' | 'failed'> {
  try {
    if (typeof navigator.share === 'function') {
      await navigator.share(input);
      return 'shared';
    }
  } catch (error) {
    // The user dismissing the share sheet is not a failure.
    if (error instanceof DOMException && error.name === 'AbortError') return 'shared';
  }
  try {
    await navigator.clipboard.writeText([input.text, input.url].filter(Boolean).join('\n'));
    return 'copied';
  } catch {
    return 'failed';
  }
}
