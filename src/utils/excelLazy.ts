/**
 * The Excel library (xlsx) is ~1 MB. Load it only when the user actually
 * imports or exports, so the app opens fast.
 */
export function loadExcel() {
  return import('./excel');
}
