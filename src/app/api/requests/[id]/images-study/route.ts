import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { loadImageStudy, runImagesGeneration } from '@/lib/image-study';
import { publicText, visibleBody } from '@/lib/ad-visual';

type Ctx = { params: Promise<{ id: string }> };

const ACTIONS = [
  'generate-next', 'set-status', 'generate-declinaisons', 'regenerate-main', 'regenerate-variant', 'add', 'delete',
] as const;

// Une seule génération à la fois par demande : évite de payer deux fois la même image.
const running = new Set<string>();

export async function GET(_req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;
  const { ads, elements, warning } = await loadImageStudy(id);
  return NextResponse.json({
    warning,
    ads: ads.map((ad) => ({
      numero: ad.numero,
      signature: ad.signature,
      angle: String(ad.data.angle || ''),
      hook: publicText(ad.hookTexte),
      body: visibleBody(ad.bodyTexte),
      cta: publicText(ad.ctaTexte),
    })),
    elements: elements.map((el) => ({ id: el.id, stableId: el.stableId, data: el.data })),
  });
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const action = ACTIONS.find((a) => a === body?.action);
  if (!action) return NextResponse.json({ error: 'Action inconnue' }, { status: 400 });

  if (running.has(id)) {
    return NextResponse.json({ error: 'Une génération est déjà en cours pour cette demande.' }, { status: 409 });
  }
  running.add(id);
  try {
    const result = await runImagesGeneration(id, session.id, action, body);
    return NextResponse.json(result, { status: result.error ? 400 : 200 });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Erreur Images' }, { status: 500 });
  } finally {
    running.delete(id);
  }
}
