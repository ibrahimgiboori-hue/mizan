import React, { createContext, useContext } from 'react';
import { DEFAULT_LOGO_FULL, DEFAULT_LOGO_MARK } from '../../assets/brandLogo';

interface BrandValue {
  /** Logo for documents (full lockup). */
  logoUrl: string;
  /** Logo for small places such as the sidebar. */
  markUrl: string;
  isCustom: boolean;
}

const BrandContext = createContext<BrandValue>({ logoUrl: DEFAULT_LOGO_FULL, markUrl: DEFAULT_LOGO_MARK, isCustom: false });

export function BrandProvider({ logoDataUrl, children }: { logoDataUrl?: string; children: React.ReactNode }) {
  const value: BrandValue = logoDataUrl
    ? { logoUrl: logoDataUrl, markUrl: logoDataUrl, isCustom: true }
    : { logoUrl: DEFAULT_LOGO_FULL, markUrl: DEFAULT_LOGO_MARK, isCustom: false };
  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
}

export const useBrand = () => useContext(BrandContext);

/** Reads an uploaded image and returns a compact data URL (raster images are scaled to fit 512 px). */
export async function readLogoFile(file: File): Promise<string> {
  const asDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  if (file.type === 'image/svg+xml') {
    if (file.size > 400_000) throw new Error('too-large');
    return asDataUrl(file);
  }
  const src = await asDataUrl(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('unreadable'));
    el.src = src;
  });
  const scale = Math.min(1, 512 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('unreadable');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}
