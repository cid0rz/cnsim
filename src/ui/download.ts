/** Hands the browser a text to save as a file. */
export function downloadText(filename: string, text: string, type = 'application/json'): void {
  downloadBlob(filename, new Blob([text], { type }));
}

/** Hands the browser some bytes to save as a file. */
export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A board's name as a file name. */
export function boardFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  return `${name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').trim() || 'board'}.cnsim.json`;
}

/** A name as part of a file name. */
export const fileSafe = (name: string) =>
  // eslint-disable-next-line no-control-regex
  name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').trim() || 'solution';
