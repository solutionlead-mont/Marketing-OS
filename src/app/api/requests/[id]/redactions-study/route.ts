import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import {
  coverageRows,
  generateAdditionalAd,
  loadRedactionStudy,
  redactionControleValide,
  runRedactionsGeneration,
  saveRedactionStudy,
  type ControleReponse,
} from '@/lib/redaction-study';

type Ctx = { params: Promise<{ id: string }> };

// Dédoublonnage des appels « initial » simultanés (React StrictMode, double-clic).
const initialInFlight = new Map<string, Promise<unknown>>();

async function runOnce(
  requestId: string,
  createdById: string,
  action: 'initial' | 'generate-missing' | 'generate-more' | 'regenerate',
  body: Record<string, unknown>,
): Promise<unknown> {
  const key = `${requestId}:${action}:${String(body?.pairKey || body?.stableId || '')}`;
  const existing = initialInFlight.get(key);
  if (existing) return existing;
  const promise = action === 'generate-more'
    ? generateAdditionalAd(requestId, createdById, String(body?.pairKey || ''))
    : runRedactionsGeneration(requestId, createdById, action, body);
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
  const { state, pairs, elements, diff, signature, ton } = await loadRedactionStudy(id);
  return NextResponse.json({
    state,
    diff,
    pairsCount: pairs.length,
    adsCount: elements.length,
    signature,
    ton,
    coverage: coverageRows(pairs, elements),
    warning: state.warning || (diff.added.length || diff.modified.length || diff.removed.length
      ? `Nouvelles données disponibles : ${[...diff.added, ...diff.modified, ...diff.removed].join(', ')}.`
      : null),
    controlBlocked: !redactionControleValide(state.controleFinal),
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
      if (!/^(10|[1-9])$/.test(question) || !['OUI', 'NON'].includes(value)) {
        return NextResponse.json({ error: 'Réponse de contrôle invalide (OUI ou NON)' }, { status: 400 });
      }
      const { state } = await loadRedactionStudy(id);
      const saved = await saveRedactionStudy(id, {
        controleFinal: { ...state.controleFinal, [question]: value },
      }, session.id);
      return NextResponse.json({ state: saved.state, controlBlocked: !redactionControleValide(saved.state.controleFinal) });
    }
    if (action === 'dismiss-warning') {
      const { pairs } = await loadRedactionStudy(id);
      const pairSignatures = Object.fromEntries(pairs.map((p) => [p.key, p.signature]));
      const saved = await saveRedactionStudy(id, { pairSignatures, warning: null }, session.id);
      return NextResponse.json({ state: saved.state, controlBlocked: !redactionControleValide(saved.state.controleFinal) });
    }
    if (!['initial', 'generate-missing', 'generate-more', 'regenerate'].includes(action)) {
      return NextResponse.json({ error: 'Action inconnue' }, { status: 400 });
    }
    const result = await runOnce(id, session.id, action as 'initial' | 'generate-missing' | 'generate-more' | 'regenerate', body);
    if (result && typeof result === 'object' && 'error' in result) {
      return NextResponse.json(result, { status: 400 });
    }
    return NextResponse.json(result);
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Erreur Rédactions' }, { status: 500 });
  }
}
