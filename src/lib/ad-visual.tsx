// Visuel publicitaire final : photo SANS texte + calques accroche / texte / bouton / logo.
// Composé à la demande : changer le hook actif met le visuel à jour sans repayer une image.
// Seul le texte destiné au client apparaît : jamais le brief (couleurs, polices, composants…).

import { ImageResponse } from 'next/og';
import { readUpload } from '@/lib/ai';

export type AdVisualFormat = 'carree' | 'verticale' | 'portrait';

export const AD_VISUAL_SIZES: Record<AdVisualFormat, { width: number; height: number }> = {
  carree: { width: 1080, height: 1080 },
  verticale: { width: 1080, height: 1920 },
  portrait: { width: 1080, height: 1350 },
};

export type AdVisualInput = {
  format: AdVisualFormat;
  photoUrl: string;
  hook: string;
  body?: string;
  cta?: string;
  companyName: string;
  logoUrl?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  mainTypography?: string | null;
  secondaryTypography?: string | null;
};

const DARK = '#0F172A';

/** Retire les étiquettes internes ([À CONFIRMER], [NON AFFICHÉ]…) d'un texte client. */
export function publicText(value: unknown): string {
  return String(value ?? '').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Le body est masqué s'il est marqué [NON AFFICHÉ] ou trop long pour rester lisible. */
export function visibleBody(value: unknown): string {
  if (/\[\s*NON AFFICH[ÉE]\s*\]/i.test(String(value ?? ''))) return '';
  const text = publicText(value);
  return text.length <= 90 ? text : '';
}

function hexColor(value: string | null | undefined, fallback: string): string {
  return /^#[0-9a-f]{6}$/i.test(String(value || '').trim()) ? String(value).trim() : fallback;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r},${g},${b},${alpha})`;
}

/* ---------- Polices de la marque (Google Fonts, gardées en mémoire) ---------- */

const fontCache = new Map<string, ArrayBuffer>();

async function loadFont(family: string, weight: 500 | 700 | 800): Promise<ArrayBuffer | null> {
  const key = `${family}:${weight}`;
  const cached = fontCache.get(key);
  if (cached) return cached;
  try {
    const css = await fetch(
      `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${weight}`,
      { signal: AbortSignal.timeout(8000) },
    );
    const url = css.ok ? (await css.text()).match(/url\((https:\/\/[^)]+\.(?:ttf|otf|woff))\)/)?.[1] : null;
    if (!url) return null;
    const file = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!file.ok) return null;
    const data = await file.arrayBuffer();
    fontCache.set(key, data);
    return data;
  } catch {
    return null; // hors ligne ou police inconnue : police par défaut
  }
}

/* ---------- Images locales ---------- */

async function loadPicture(
  url: string | null | undefined,
  options: { width: number; height: number; fit: 'cover' | 'inside'; trim?: boolean },
): Promise<{ src: string; width: number; height: number } | null> {
  const file = await readUpload(url);
  if (!file) return null;
  try {
    const { default: sharp } = await import('sharp');
    const base = options.trim ? sharp(await sharp(file.bytes).trim().toBuffer()) : sharp(file.bytes).rotate();
    const resized = base.resize({ width: options.width, height: options.height, fit: options.fit });
    const { data, info } = await (options.fit === 'cover' ? resized.jpeg({ quality: 92 }) : resized.png())
      .toBuffer({ resolveWithObject: true });
    return {
      src: `data:image/${options.fit === 'cover' ? 'jpeg' : 'png'};base64,${data.toString('base64')}`,
      width: info.width,
      height: info.height,
    };
  } catch {
    return { src: `data:${file.mime};base64,${file.bytes.toString('base64')}`, width: options.width, height: options.height };
  }
}

/* ---------- Composition ---------- */

function hookSize(length: number): number {
  if (length <= 28) return 104;
  if (length <= 42) return 90;
  if (length <= 60) return 76;
  if (length <= 90) return 62;
  return 50;
}

export async function composeAdVisual(input: AdVisualInput): Promise<Buffer> {
  const { width, height } = AD_VISUAL_SIZES[input.format];
  const vertical = input.format === 'verticale';
  const primary = hexColor(input.primaryColor, '#4F46E5');
  const secondary = hexColor(input.secondaryColor, DARK);
  const veil = luminance(secondary) < 0.12 ? secondary : DARK;
  const ctaColor = luminance(primary) > 0.4 ? DARK : '#FFFFFF';

  const titleFamily = input.mainTypography?.trim() || 'Montserrat';
  const textFamily = input.secondaryTypography?.trim() || titleFamily;
  const [photo, logo, titleFont, bodyFont, ctaFont] = await Promise.all([
    loadPicture(input.photoUrl, { width, height, fit: 'cover' }),
    loadPicture(input.logoUrl, { width: 210, height: 116, fit: 'inside', trim: true }),
    loadFont(titleFamily, 800).then((f) => f || loadFont(titleFamily, 700)),
    loadFont(textFamily, 500),
    loadFont(textFamily, 700),
  ]);
  if (!photo) throw new Error('Photo introuvable : régénérez l’image.');

  const fonts = [
    titleFont && { name: 'AdTitle', data: titleFont, weight: 800 as const, style: 'normal' as const },
    bodyFont && { name: 'AdText', data: bodyFont, weight: 500 as const, style: 'normal' as const },
    ctaFont && { name: 'AdText', data: ctaFont, weight: 700 as const, style: 'normal' as const },
  ].filter((f) => !!f);

  const hook = publicText(input.hook);
  const body = visibleBody(input.body);
  const cta = publicText(input.cta);
  const margin = 72;

  const brand = logo ? (
    <div style={{ display: 'flex', padding: '18px 24px', borderRadius: 22, background: '#FFFFFF' }}>
      {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
      <img src={logo.src} width={logo.width} height={logo.height} />
    </div>
  ) : (
    <div style={{ display: 'flex', fontFamily: 'AdText', fontWeight: 700, fontSize: 32 }}>{publicText(input.companyName)}</div>
  );
  const button = cta ? (
    <div
      style={{
        display: 'flex', padding: '26px 44px', borderRadius: 18, background: primary, color: ctaColor,
        fontFamily: 'AdText', fontWeight: 700, fontSize: cta.length > 28 ? 32 : 38,
      }}
    >
      {cta}
    </div>
  ) : <div style={{ display: 'flex' }} />;

  // 9:16 : tout reste dans la zone sûre Meta (14 % haut, 35 % bas, 6 % côtés).
  const response = new ImageResponse(
    (
      <div style={{ display: 'flex', position: 'relative', width: '100%', height: '100%', color: '#FFFFFF' }}>
        {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
        <img src={photo.src} width={width} height={height} style={{ position: 'absolute', top: 0, left: 0, objectFit: 'cover' }} />
        <div
          style={{
            display: 'flex', position: 'absolute', top: 0, left: 0, width: '100%', height: '100%',
            backgroundImage: vertical
              ? `linear-gradient(180deg, ${rgba(veil, 0.88)} 0%, ${rgba(veil, 0.8)} 38%, ${rgba(veil, 0)} 66%)`
              : `linear-gradient(180deg, ${rgba(veil, 0.9)} 0%, ${rgba(veil, 0.74)} 34%, ${rgba(veil, 0)} 62%, ${rgba(veil, 0)} 76%, ${rgba(veil, 0.55)} 100%)`,
          }}
        />
        <div
          style={{
            display: 'flex', flexDirection: 'column', position: 'absolute', top: 0, left: 0,
            width, height, justifyContent: vertical ? 'flex-start' : 'space-between',
            padding: vertical ? `${Math.round(height * 0.14) + 24}px ${margin}px 0` : margin,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
            {vertical ? <div style={{ display: 'flex', marginBottom: 44 }}>{brand}</div> : null}
            <div
              style={{
                display: 'flex', fontFamily: 'AdTitle', fontWeight: 800, fontSize: hookSize(hook.length),
                lineHeight: 1.06, letterSpacing: '-0.02em', textWrap: 'balance',
              }}
            >
              {hook}
            </div>
            {body ? (
              <div style={{ display: 'flex', marginTop: 30, fontFamily: 'AdText', fontWeight: 500, fontSize: 38, lineHeight: 1.35, maxWidth: 860 }}>
                {body}
              </div>
            ) : null}
            {vertical ? <div style={{ display: 'flex', marginTop: 48 }}>{button}</div> : null}
          </div>
          {vertical ? null : (
            <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
              {button}
              {brand}
            </div>
          )}
        </div>
      </div>
    ),
    { width, height, ...(fonts.length ? { fonts } : {}) },
  );
  return Buffer.from(await response.arrayBuffer());
}
