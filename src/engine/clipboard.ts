/** Report success only after the browser has accepted the write. */
export async function copyText(text: string, notify?: (message: string) => void): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    notify?.("[x] Clipboard unavailable. Select the text and copy it manually.");
    return false;
  }
  notify?.("[ok] Copied to the clipboard.");
  return true;
}
