/** Dates as CNSim shows them everywhere: day/month/year, whatever the browser's own language. */

const two = (n: number) => String(n).padStart(2, '0');

/** dd/mm/yyyy */
export function formatDate(at: number | Date): string {
  const d = new Date(at);
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** dd/mm/yyyy hh:mm, on a 24-hour clock. */
export function formatDateTime(at: number | Date): string {
  const d = new Date(at);
  return `${formatDate(d)} ${two(d.getHours())}:${two(d.getMinutes())}`;
}
