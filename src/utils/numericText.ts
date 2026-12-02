/**
 * Turns whatever was typed into a plain decimal string: Arabic-Indic (٠-٩) and
 * Eastern Arabic-Indic (۰-۹) digits become 0-9, the Arabic decimal separator (٫)
 * becomes ".", thousands separators and any other character are dropped, and
 * only the first decimal point is kept.
 */
export function normalizeNumericText(raw: string): string {
  let out = '';
  let seenDot = false;
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    let c = ch;
    if (code >= 0x0660 && code <= 0x0669) c = String(code - 0x0660);
    else if (code >= 0x06f0 && code <= 0x06f9) c = String(code - 0x06f0);
    else if (ch === '٫') c = '.';
    if (c >= '0' && c <= '9') {
      out += c;
    } else if (c === '.' && !seenDot) {
      out += '.';
      seenDot = true;
    }
  }
  return out;
}
