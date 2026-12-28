import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { callClaude } from '@/lib/ai';
import { listElements, type StructuredElement } from '@/lib/elements';
import { renderElementsMarkdown } from '@/lib/elements';
import { prisma } from '@/lib/prisma';
import { generateOffresStep, persistGeneratedOffres } from '@/lib/offres';
import { toAiContext } from '@/lib/request-context';
import {
  analyzeImportedAds,
  buildResearchPlan,
  clip,
  getLiveInputSignature,
  loadOfferStudy,
  saveOfferStudy,
  todayIso,
  type ImportedAd,
  type OfferStudyStateData,
} from '@/lib/offer-study';
import { extractAdsFromMaterial } from '@/lib/ad-import';
import { offreControleValide } from '@/lib/offer-document';

type Ctx = { params: Promise<{ id: string }> };

// Dédoublonnage des appels « initial » simultanés (React StrictMode, double-clic,
// reprises réseau) : une seule préparation / génération par demande à la fois.
const initialInFlight = new Map<string, Promise<unknown>>();

async function loadContext(requestId: string) {
  const [request, services, avatars, offers, studyRow] = await Promise.all([
    prisma.request.findUnique({ where: { id: requestId }, include: { services: { orderBy: { order: 'asc' } } } }),
    prisma.service.findMany({ where: { requestId }, orderBy: { order: 'asc' } }),
    listElements(requestId, 'profile'),
    listElements(requestId, 'offres'),
    prisma.workflowStep.findUnique({ where: { requestId_stepKey: { requestId, stepKey: 'offres' } } }),
  ]);
  return { request, services, avatars, offers, studyRow };
}

function previousSteps(stepOrder: number, requestId: string) {
  return prisma.workflowStep
    .findMany({ where: { requestId, stepOrder: { lt: stepOrder } }, orderBy: { stepOrder: 'asc' } })
    .then((steps) => steps.filter((s) => s.content).map((s) => ({ title: s.title, content: s.content })));
}

async function runInitialOnce(requestId: string, createdById: string): Promise<unknown> {
  const existing = initialInFlight.get(requestId);
  if (existing) return existing;
  const promise = (async () => {
    const { state, dataChanged } = await loadOfferStudy(requestId);
    const { request, services, avatars, offers, studyRow } = await loadContext(requestId);
    if (!request) throw new Error('Demande introuvable');
    if (offers.length) {
      return {
        skipped: true,
        state,
        dataChanged,
        notice: dataChanged
          ? 'Données modifiées (Services ou Avatars) : aucune mise à jour lancée automatiquement. Les champs modifiés à la main seront conservés si vous demandez une mise à jour.'
          : undefined,
      };
    }
    const plan = state.plan.length ? state.plan : await buildResearchPlan(avatars, services, state.ton);
    let next = await analyzeImportedAds({ ...state, plan }, avatars, services.map((s) => s.description).join(' | '));
    next.inputSignature = await getLiveInputSignature(requestId);
    const saved = await saveOfferStudy(requestId, next, createdById);
    const previous = await previousSteps(studyRow?.stepOrder ?? 3, requestId);
    const result = await generateOffresStep(
      { ...toAiContext(request), services: request.services },
      previous,
      avatars,
      saved.state,
      offers,
    );
    const persisted = await persistGeneratedOffres(requestId, result.elements, createdById);
    return {
      skipped: false,
      state: saved.state,
      dataChanged: false,
      offersCount: persisted.elements.length,
      warning: result.warning,
      apiError: result.apiError,
      invalidated: persisted.invalidated,
    };
  })();
  initialInFlight.set(requestId, promise);
  try {
    return await promise;
  } finally {
    initialInFlight.delete(requestId);
  }
}

async function generateAndPersist(requestId: string, createdById: string) {
  const { request, avatars, offers, studyRow } = await loadContext(requestId);
  if (!request) throw new Error('Demande introuvable');
  const { state, dataChanged } = await loadOfferStudy(requestId);
  const previous = await previousSteps(studyRow?.stepOrder ?? 3, requestId);
  const result = await generateOffresStep(
    { ...toAiContext(request), services: request.services },
    previous,
    avatars,
    state,
    offers,
  );
  const saved = await persistGeneratedOffres(requestId, result.elements, createdById);
  return {
    ...result,
    ...saved,
    dataChanged,
    controlBlocked: !offreControleValide(state.controleFinal),
  };
}

export async function GET(_req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;
  const { state, dataChanged } = await loadOfferStudy(id);
  const { offers } = await loadContext(id);
  return NextResponse.json({
    state,
    dataChanged,
    offersCount: offers.length,
    controlBlocked: !offreControleValide(state.controleFinal),
  });
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || 'initial');
  const { state, dataChanged } = await loadOfferStudy(id);
  const { request, services, avatars, offers } = await loadContext(id);
  if (!request) return NextResponse.json({ error: 'Demande introuvable' }, { status: 404 });

  try {
    // Première ouverture : vérifier les données, préparer le plan, analyser les
    // publicités déjà importées, créer les offres + témoins + variantes.
    // Ouvertures suivantes : charger sans rien relancer.
    if (action === 'initial') {
      return NextResponse.json(await runInitialOnce(id, session.id));
    }

    // Mise à jour explicite sur demande de l'utilisateur (ne remplace jamais un
    // champ modifié à la main ; ancienne et nouvelle versions conservées).
    if (action === 'update-offers') {
      const generated = await generateAndPersist(id, session.id);
      const saved = await saveOfferStudy(id, { inputSignature: await getLiveInputSignature(id) }, session.id);
      return NextResponse.json({
        ...generated,
        state: saved.state,
        dataChanged: false,
        notice: 'Étude mise à jour : les champs modifiés à la main ont été conservés, la proposition IA est consultable dans « Entrée précédente / Proposition IA ».',
      });
    }

    if (action === 'accept-data-changes') {
      const saved = await saveOfferStudy(id, { inputSignature: await getLiveInputSignature(id) }, session.id);
      return NextResponse.json({ state: saved.state, dataChanged: false, notice: 'Signature des données d’entrée mise à jour. Aucune régénération lancée.' });
    }

    if (action === 'set-tone') {
      const ton = body.ton === 'Tutoiement' ? 'Tutoiement' : 'Vouvoiement';
      const saved = await saveOfferStudy(id, { ton }, session.id);
      return NextResponse.json({ state: saved.state, dataChanged });
    }

    // Nouveau plan de recherche (mots-clés) sans toucher aux publicités ni aux offres.
    if (action === 'rebuild-plan') {
      const saved = await saveOfferStudy(id, { plan: await buildResearchPlan(avatars, services, state.ton) }, session.id);
      return NextResponse.json({ state: saved.state, dataChanged });
    }

    // Importation rapide : textes collés et captures lus par l'IA, puis analyse.
    if (action === 'import-ads-ai') {
      const extracted = await extractAdsFromMaterial({
        text: String(body.text || ''),
        captures: Array.isArray(body.captures) ? body.captures.map((c: unknown) => String(c)) : [],
        pays: body.pays === 'États-Unis' ? 'États-Unis' : 'Canada',
        avatarCible: avatars.some((a) => a.stableId === body.avatarCible) ? String(body.avatarCible) : avatars[0]?.stableId || '',
        existing: state.ads,
      });
      if (extracted.error) return NextResponse.json({ error: extracted.error }, { status: 400 });
      const merged = await analyzeImportedAds(
        { ...state, ads: [...state.ads, ...extracted.ads] },
        avatars,
        services.map((s) => s.description).join(' | '),
      );
      const saved = await saveOfferStudy(id, merged, session.id);
      const skipped = extracted.duplicates ? ` ${extracted.duplicates} déjà importée(s), ignorée(s).` : '';
      return NextResponse.json({
        state: saved.state,
        added: extracted.ads.length,
        dataChanged,
        notice: `${extracted.ads.length} publicité(s) importée(s).${skipped} Vérifiez le tableau, puis mettez à jour les offres.`,
      });
    }

    // Importation humanisée de publicités (liens, captures, textes) — PUB-xxx.
    if (action === 'import-ads') {
      const incoming = Array.isArray(body.ads) ? body.ads : body.ad ? [body.ad] : [];
      const ads: ImportedAd[] = [];
      for (const item of incoming) {
        if (!item || typeof item !== 'object') continue;
        const lien = clip(String(item.lien || ''), 600);
        const accroche = clip(String(item.accroche || ''), 400);
        const texte = clip(String(item.texte || item.offre || ''), 800);
        // Un lien seul ne contient rien à analyser : l'app ne peut pas lire la page Meta.
        if (!accroche && !texte && !String(item.promesse || '').trim()) continue;
        const n = state.ads.length + ads.length + 1;
        ads.push({
          id: `PUB-${String(n).padStart(3, '0')}`,
          lien,
          annonceur: clip(String(item.annonceur || '[À COMPLÉTER]'), 160),
          pays: clip(String(item.pays || '[À COMPLÉTER]'), 120),
          dateDebut: clip(String(item.dateDebut || '[À COMPLÉTER]'), 60),
          dateConsultation: clip(String(item.dateConsultation || todayIso()), 60),
          accroche,
          promesse: clip(String(item.promesse || ''), 400),
          offre: texte || clip(String(item.offre || ''), 400),
          bonus: clip(String(item.bonus || ''), 200),
          garantie: clip(String(item.garantie || ''), 200),
          attraction: clip(String(item.attraction || ''), 200),
          appelALAction: clip(String(item.appelALAction || ''), 160),
          visuel: clip(String(item.visuel || ''), 300),
          difference: clip(String(item.difference || ''), 300),
          pertinence: 'PARTIELLEMENT PERTINENTE',
          justification: '[À CONFIRMER] — classification à vérifier par analyse IA',
          avatarCible: clip(String(item.avatarCible || avatars[0]?.stableId || '[À COMPLÉTER]'), 40),
        });
      }
      if (!ads.length) return NextResponse.json({ error: 'Aucune publicité exploitable : ajoutez au moins l’accroche, la promesse ou le texte. Un lien seul ne peut pas être analysé.' }, { status: 400 });
      const merged = await analyzeImportedAds(
        { ...state, ads: [...state.ads, ...ads] },
        avatars,
        services.map((s) => s.description).join(' | '),
      );
      const saved = await saveOfferStudy(id, merged, session.id);
      return NextResponse.json({ state: saved.state, added: ads.length, dataChanged });
    }

    if (action === 'delete-ad') {
      const adId = String(body.adId || '');
      const ads = state.ads.filter((a) => a.id !== adId).map((a, i) => ({ ...a, id: `PUB-${String(i + 1).padStart(3, '0')}` }));
      const merged = await analyzeImportedAds({ ...state, ads }, avatars, services.map((s) => s.description).join(' | '));
      const saved = await saveOfferStudy(id, merged, session.id);
      return NextResponse.json({ state: saved.state, dataChanged });
    }

    if (action === 'analyze-ads') {
      const merged = await analyzeImportedAds(state, avatars, services.map((s) => s.description).join(' | '));
      const saved = await saveOfferStudy(id, merged, session.id);
      return NextResponse.json({ state: saved.state, dataChanged });
    }

    // Contrôle final OUI / NON / À CONFIRMER + recommandation + questions.
    if (action === 'set-control') {
      const patch: Partial<OfferStudyStateData> = {};
      if (body.controleFinal && typeof body.controleFinal === 'object') {
        patch.controleFinal = { ...state.controleFinal, ...body.controleFinal };
      }
      if (body.recommandation && typeof body.recommandation === 'object') {
        patch.recommandation = {
          offre: clip(String(body.recommandation.offre || state.recommandation.offre || ''), 400),
          raison: clip(String(body.recommandation.raison || state.recommandation.raison || ''), 900),
        };
      }
      if (Array.isArray(body.questions)) {
        patch.questions = body.questions.map((q: unknown) => clip(String(q), 300)).filter(Boolean);
      }
      const saved = await saveOfferStudy(id, patch, session.id);
      return NextResponse.json({
        state: saved.state,
        controlBlocked: !offreControleValide(saved.state.controleFinal),
        dataChanged,
      });
    }

    // Génération des 3 différenciations / conclusions à partir des PUB-xx + avatars.
    if (action === 'generate-recommendation' && process.env.CLAUDE_API_KEY) {
      const raw = await callClaude(
        `Tu es l'Architecte des offres. Entreprise : ${request.companyName} — ${services.map((s) => s.description).join(' | ')}.\n` +
        `Avatars validés :\n${renderElementsMarkdown('profile', avatars).slice(0, 4000)}\n` +
        `Fiches offres :\n${renderElementsMarkdown('offres', offers).slice(0, 6000)}\n` +
        `Conclusions concurrentielles : ${JSON.stringify(state.conclusions || null)}\n` +
        `Règles : aucune invention de prix, résultat, témoignage, capacité ou condition ; pas de garantie obligatoire ; offre la plus pertinente, pas la plus chargée.\n` +
        `Réponds UNIQUEMENT avec un JSON valide : {"offre":"<OF-xxx et nom>", "raison":"<pourquoi cette offre pour la première campagne>"}`,
        3000,
      );
      const start = raw.indexOf('{');
      const end = raw.lastIndexOf('}');
      if (start >= 0 && end > start) {
        const parsed = JSON.parse(raw.slice(start, end + 1));
        const saved = await saveOfferStudy(
          id,
          { recommandation: { offre: clip(String(parsed.offre || ''), 400), raison: clip(String(parsed.raison || ''), 900) } },
          session.id,
        );
        return NextResponse.json({ state: saved.state, dataChanged });
      }
      return NextResponse.json({ error: 'Recommandation non exploitable' }, { status: 400 });
    }

    return NextResponse.json({ error: 'Action inconnue' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ error: clip(error?.message || 'Erreur étude offres', 240) }, { status: 500 });
  }
}
