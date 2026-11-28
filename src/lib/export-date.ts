/** Consistent human-readable date used in exported reports. */
export function formatExportDate(date: Date): string {
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}
