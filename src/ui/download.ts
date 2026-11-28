/** Hands the browser a text to save as a file. */
export function downloadText(filename: string, text: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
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
