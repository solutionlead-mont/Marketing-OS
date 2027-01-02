import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { loadImageStudy } from '@/lib/image-study';
import { AD_VISUAL_SIZES, composeAdVisual, type AdVisualFormat } from '@/lib/ad-visual';

type Ctx = { params: Promise<{ id: string; elementId: string }> };

/** GET — visuel final en PNG : photo + accroche, texte, bouton et vrai logo. */
export async function GET(req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id, elementId } = await params;
  const asked = req.nextUrl.searchParams.get('format') || 'carree';
  if (!(asked in AD_VISUAL_SIZES)) return NextResponse.json({ error: 'Format invalide' }, { status: 400 });
  const format = asked as AdVisualFormat;

  const [{ ads, elements }, request] = await Promise.all([
    loadImageStudy(id),
    prisma.request.findUnique({ where: { id } }),
  ]);
  const element = elements.find((e) => e.id === elementId);
  const ad = ads.find((a) => a.numero === String(element?.data.publiciteAssociee || ''));
  if (!request || !element || !ad) return NextResponse.json({ error: 'Visuel introuvable' }, { status: 404 });

  // Photo dédiée au format si elle existe, sinon recadrage de l'image principale.
  const variants = element.data[format];
  const own = Array.isArray(variants) ? String((variants[0] as Record<string, unknown>)?.url || '') : '';
  const photoUrl = own || String(element.data.imagePrincipale || '');
  if (!photoUrl) return NextResponse.json({ error: 'Aucune image générée' }, { status: 404 });

  try {
    const png = await composeAdVisual({
      format, photoUrl,
      hook: ad.hookTexte, body: ad.bodyTexte, cta: ad.ctaTexte,
      companyName: request.companyName, logoUrl: request.logoPath,
      primaryColor: request.primaryColor, secondaryColor: request.secondaryColor,
      mainTypography: request.mainTypography, secondaryTypography: request.secondaryTypography,
    });
    const suffix = { carree: '1x1', verticale: '9x16', portrait: '4x5' }[format];
    const disposition = req.nextUrl.searchParams.has('download') ? 'attachment' : 'inline';
    return new NextResponse(new Uint8Array(png), {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'private, max-age=3600',
        'Content-Disposition': `${disposition}; filename="${ad.numero.replace(/[^\w-]/g, '')}_${element.stableId}_${suffix}.png"`,
      },
    });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Composition impossible' }, { status: 500 });
  }
}
