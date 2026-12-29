import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import {
  captureControleValide,
  computeOffersSignatureMap,
  loadCaptureStudy,
  runCapturesGeneration,
  saveCaptureStudy,
  warningForDiff,
  type ControleReponse,
} from '@/lib/capture-study';

type Ctx = { params: Promise<{ id: string }> };

// Dédoublonnage des appels « initial » simultanés (React StrictMode, double-clic,
// reprises réseau) : une seule génération par demande à la fois.
const initialInFlight = new Map<string, Promise<unknown>>();

async function runOnce(
  requestId: string,
  createdById: string,
  action: 'initial' | 'generate-missing' | 'regenerate',
  body: Record<string, unknown>,
): Promise<unknown> {
  const key = `${requestId}:${action}`;
  const existing = initialInFlight.get(key);
  if (existing) return existing;
  const promise = runCapturesGeneration(requestId, createdById, action, body);
  initialInFlight.set(key, promise);
  try {
    return await promise;
  } finally {
    initialInFlight.delete(key);
  }
}

export async function GET(_req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;
  const { state, offers, captures, diff } = await loadCaptureStudy(id);
  return NextResponse.json({
    state,
    diff,
    offersCount: offers.length,
    capturesCount: captures.length,
    offers: offers.map((o) => ({
      stableId: o.stableId,
      numeroOffre: String(o.data.numeroOffre || ''),
      langues: String(o.data.langues || ''),
    })),
    captures: captures.map((c) => ({
      stableId: c.stableId,
      offreCible: String(c.data.offreCible || ''),
      codeArchitecture: String(c.data.codeArchitecture || ''),
      type: String(c.data.type || ''),
    })),
    warning: warningForDiff(diff) || state.warning,
    controlBlocked: !captureControleValide(state.controleFinal),
  });
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || 'initial');

  try {
    if (action === 'set-control') {
      const question = String(body?.question || '');
      const value = String(body?.value || '') as ControleReponse;
      if (!/^(10|[1-9])$/.test(question) || !['OUI', 'NON', 'À CONFIRMER'].includes(value)) {
        return NextResponse.json({ error: 'Réponse de contrôle invalide' }, { status: 400 });
      }
      const { state } = await loadCaptureStudy(id);
      const saved = await saveCaptureStudy(id, {
        controleFinal: { ...state.controleFinal, [question]: value },
      }, session.id);
      return NextResponse.json({ state: saved.state, controlBlocked: !captureControleValide(saved.state.controleFinal) });
    }
    if (action === 'dismiss-warning') {
      // Acquitter l'avertissement = prendre acte des offres ajoutées/modifiées
      // sans régénérer ni écraser les architectures existantes.
      const { offers } = await loadCaptureStudy(id);
      const saved = await saveCaptureStudy(id, {
        offerSignatures: computeOffersSignatureMap(offers),
        warning: null,
      }, session.id);
      return NextResponse.json({ state: saved.state, controlBlocked: !captureControleValide(saved.state.controleFinal) });
    }
    if (!['initial', 'generate-missing', 'regenerate'].includes(action)) {
      return NextResponse.json({ error: 'Action inconnue' }, { status: 400 });
    }
    const result = await runOnce(id, session.id, action as 'initial' | 'generate-missing' | 'regenerate', body);
    return NextResponse.json(result);
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Erreur Captures' }, { status: 500 });
  }
}
