// Étape 4 « CAPTURES » — AGENT : ARCHITECTE DES CAPTURES.
// Détecte les offres ajoutées ou modifiées depuis la première génération,
// génère uniquement les architectures manquantes, conserve les architectures
// existantes (et leurs champs modifiés à la main), et porte le contrôle final
// en 10 questions.

import { createHash } from 'node:crypto';
import { buildStepPrompt, callClaude, type PreviousStep } from '@/lib/ai';
import { prisma } from '@/lib/prisma';
import {
  applyCapturesDefaults,
  listElements,
  normalizeElements,
  renderElementsMarkdown,
  syncStepContentFromElements,
  type ElementData,
  type StructuredElement,
} from '@/lib/elements';
import { toAiContext, type AiRequestContext } from '@/lib/request-context';

export type ControleReponse = 'OUI' | 'NON' | 'À CONFIRMER';

export type CaptureStudyStateData = {
  inputSignature: string;
  offerSignatures: Record<string, string>;
  controleFinal: Record<string, ControleReponse>;
  warning?: string | null;
  updatedAt?: string;
};

export const CONTROLE_CAPTURES_QUESTIONS: string[] = [
  'L’architecture correspond-elle à l’offre associée ?',
  'Le choix du parcours (Lead Form ou Tunnel) est-il justifié ?',
  'Le contenu correspond-il à l’avatar ciblé et à sa langue ?',
  'Le message est-il cohérent avec la promesse commerciale de l’offre ?',
  'Les questions permettent-elles une qualification pertinente ?',
  'Les coordonnées demandées sont-elles nécessaires ?',
  'Le CTA correspond-il à l’action attendue ?',
  'Le tunnel présente-t-il une progression logique (opt-in → réservation) ?',
  'La VSL traite-t-elle les objections importantes de l’avatar ?',
  'Les preuves et garanties mentionnées sont-elles vérifiables ?',
];

export function clip(text: string, max: number): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Signature d'une offre : détecte toute modification de contenu, hors métadonnées de version. */
export function computeOfferSignature(offer: StructuredElement): string {
  const data: ElementData = { ...offer.data };
  delete data.sourceDonneesVersion;
  const payload = { stableId: offer.stableId, data };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16);
}

export function computeOffersSignatureMap(offers: StructuredElement[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const o of offers) out[o.stableId] = computeOfferSignature(o);
  return out;
}

/** Détecte les offres ajoutées, modifiées ou retirées depuis la dernière génération. */
export function diffOffers(
  stored: Record<string, string>,
  live: Record<string, string>,
): { added: string[]; modified: string[]; removed: string[] } {
  const added = Object.keys(live).filter((k) => !stored[k]);
  const modified = Object.keys(live).filter((k) => stored[k] && stored[k] !== live[k]);
  const removed = Object.keys(stored).filter((k) => !live[k]);
  return { added, modified, removed };
}

export async function loadCaptureStudy(requestId: string): Promise<{
  state: CaptureStudyStateData;
  offers: StructuredElement[];
  captures: StructuredElement[];
  diff: { added: string[]; modified: string[]; removed: string[] };
}> {
  const [offers, captures] = await Promise.all([
    listElements(requestId, 'offres'),
    listElements(requestId, 'captures'),
  ]);
  let row = await prisma.captureStudyState.findUnique({ where: { requestId } });
  if (!row) {
    row = await prisma.captureStudyState.create({
      data: { requestId, offerSignatures: JSON.stringify({}) },
    });
  }
  const live = computeOffersSignatureMap(offers);
  const stored = parseJson<Record<string, string>>(row.offerSignatures, {});
  const state: CaptureStudyStateData = {
    inputSignature: row.inputSignature,
    offerSignatures: stored,
    controleFinal: parseJson<Record<string, ControleReponse>>(row.controleJson, {}),
    warning: row.warning,
    updatedAt: row.updatedAt.toISOString(),
  };
  return { state, offers, captures, diff: diffOffers(stored, live) };
}

export function captureControleValide(controleFinal: Record<string, string>): boolean {
  return CONTROLE_CAPTURES_QUESTIONS.every((_, i) => controleFinal[String(i + 1)] === 'OUI');
}

export function renderCapturesDocument(
  state: CaptureStudyStateData,
  elements: StructuredElement[],
): string {
  const lines: string[] = [
    '# Architectures de capture',
    '',
    `Date de consultation : ${todayIso()} · Signature des offres : ${state.inputSignature || '[À CALCULER]'}`,
    '',
    'RÔLE : Architecte des captures. Une architecture par offre validée, Lead Form ou Tunnel de vente, avec tous les textes d’implémentation.',
    '',
    '## Règles de rédaction',
    '- Respecter l’offre associée et le langage de l’avatar ; adapter à la langue ciblée (pas de traduction littérale).',
    '- Répondre aux objections réellement identifiées, sans surcharger les formulaires.',
    '- Ne jamais inventer de preuve, résultat, témoignage, garantie ou promesse non validée ; marquer [À CONFIRMER] ce qui manque.',
    '- Aucune publication sans validation humaine.',
  ];

  if (state.warning) lines.push('', `> ⚠️ ${state.warning}`);

  lines.push('', '## Contrôle final (10 questions : OUI / NON / À CONFIRMER)');
  CONTROLE_CAPTURES_QUESTIONS.forEach((q, i) => {
    const key = String(i + 1);
    lines.push(`${key}. ${state.controleFinal[key] || 'À CONFIRMER'} — ${q}`);
  });
  if (!captureControleValide(state.controleFinal)) {
    lines.push('', '> **Statut « Validée » bloqué** : toutes les questions doivent répondre OUI.');
  }

  return `${lines.join('\n').trim()}\n\n${renderElementsMarkdown('captures', elements)}`.trim();
}

function extractObject(raw: string): Record<string, unknown> | null {
  const stripped = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const tryParse = (s: string): Record<string, unknown> | null => {
    try {
      const json = JSON.parse(s);
      const obj = Array.isArray(json) ? json[0] : json?.element || json?.architecture || json?.elements?.[0] || json;
      return obj && typeof obj === 'object' && !Array.isArray(obj) ? (obj as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };
  const direct = tryParse(stripped);
  if (direct) return direct;
  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start >= 0 && end > start) return tryParse(stripped.slice(start, end + 1));
  return null;
}

// Le protocole complet est porté par buildStepPrompt('captures') dans src/lib/ai.ts.
function buildCapturePrompt(
  request: AiRequestContext,
  previous: PreviousStep[],
  offer: StructuredElement,
  avatars: StructuredElement[],
  index: number,
): string {
  const targetAvatars = avatars.filter((a) =>
    String(offer.data.avatarsCibles || '').includes(a.stableId) ||
    String(offer.data.avatarsCibles || '').split(',').some((s) => s.trim() === a.stableId),
  );
  const avatarContext = (targetAvatars.length ? targetAvatars : avatars).slice(0, 4).map((a) => ({
    id: a.stableId,
    langue: a.data.langue,
    probleme: a.data.probleme,
    consequence: a.data.consequence,
    clientele: a.data.clientele,
    conscience: a.data.conscience,
    declencheur: a.data.evenementDeclencheur,
    hesitations: [a.data.hesitationDelai, a.data.hesitationResultat, a.data.hesitationBudget, a.data.hesitationEfforts],
    niveauConfiance: a.data.niveauConfiance,
  }));

  return `${buildStepPrompt('captures', request, previous)}

OFFRE À ARCHITECTER (source de vérité — ne RIEN inventer au-delà) :
stableId = ${offer.stableId} · numeroOffre = ${String(offer.data.numeroOffre || '')} · langues = ${String(offer.data.langues || '')}
${JSON.stringify(offer.data, null, 2)}

AVATARS ASSOCIÉS :
${JSON.stringify(avatarContext, null, 2)}

IDENTIFIANTS OBLIGATOIRES À RESPECTER :
codeArchitecture = "CA-${String(index).padStart(3, '0')}" ; numeroOffre = "${String(offer.data.numeroOffre || '')}" ; offreCible = "${offer.stableId}" ; langues = "${String(offer.data.langues || 'Français')}".

Réponds UNIQUEMENT avec un objet JSON valide de la forme {"element":{...}} contenant les champs :
codeArchitecture, numeroOffre, offreCible, langues, type, justification, comportementProspect, elementsOffre, avantagesLimites, contenuParLangue, questionsFormulaire, coordonnees, aConfirmer, controleFinal, statutArchitecture, sourceOffreVersion, contexteSupplementaire.
- contenuParLangue : objet { "Français": {...}, "Anglais": {...} } (une clé par langue de l’offre uniquement) avec hook, headlineOptin, bodyOptin, ctaOptin, confirmation ; ET pour un Tunnel de vente : headlineReservation, bodyReservation, ctaReservation, textesComplementaires, dureeVsl, texteParleVsl, suggestionsVisuellesVsl, momentsPreuvesVsl, momentCtaVsl.
- questionsFormulaire : tableau d’objets { langue, texte, typeReponse, options, obligatoire (booléen), objectif, critereQualification }.
- coordonnees : tableau d’objets { champ, obligatoire (booléen), justification, preremplissage }.
- aConfirmer : tableau de chaînes ; controleFinal : tableau de 10 chaînes « N. OUI|NON|À CONFIRMER — <question> » ; statutArchitecture = "À valider".
Aucun texte hors JSON.`;
}

/** Génère UNE architecture pour une offre (un appel Claude par offre manquante). */
export async function generateCaptureForOffer(
  request: AiRequestContext,
  previous: PreviousStep[],
  offer: StructuredElement,
  avatars: StructuredElement[],
  index: number,
  existingIds: string[],
): Promise<{ element: StructuredElement | null; apiError?: string }> {
  const prompt = buildCapturePrompt(request, previous, offer, avatars, index);
  let parsed: Record<string, unknown> | null = null;
  let apiError: string | undefined;

  if (!process.env.CLAUDE_API_KEY) {
    return { element: null, apiError: 'CLAUDE_API_KEY absente : architecture de capture non générée.' };
  }

  try {
    parsed = extractObject(await callClaude(prompt, 16000));
    if (!parsed) {
      parsed = extractObject(
        await callClaude(
          `${prompt}\n\nIMPORTANT : ta réponse précédente n'était pas au format JSON attendu. Réponds EXACTEMENT avec {"element":{...}}, un objet JSON unique, aucun texte autour.`,
          16000,
        ),
      );
    }
    if (!parsed) apiError = `Réponse IA non exploitable pour ${offer.stableId} (JSON illisible).`;
  } catch (error: any) {
    apiError = `Génération de l’architecture pour ${offer.stableId} impossible (${clip(error?.message || 'erreur IA', 120)}).`;
  }

  if (!parsed) return { element: null, apiError };

  const [normalized] = normalizeElements('captures', [parsed], existingIds);
  const data: ElementData = {
    ...normalized.data,
    codeArchitecture: `CA-${String(index).padStart(3, '0')}`,
    numeroOffre: String(offer.data.numeroOffre || ''),
    offreCible: offer.stableId,
    langues: String(offer.data.langues || 'Français'),
    sourceOffreVersion: `${computeOfferSignature(offer)} · ${todayIso()}`,
    statutArchitecture: 'À valider',
  };
  applyCapturesDefaults(normalized.stableId, data);
  return {
    element: { ...normalized, data, status: 'A_VALIDER', source: 'agent' },
    apiError,
  };
}

/** Enregistre uniquement les architectures générées, sans écraser les existantes. */
export async function persistGeneratedCaptures(
  requestId: string,
  generated: StructuredElement[],
): Promise<StructuredElement[]> {
  const existing = await prisma.workflowElement.findMany({
    where: { requestId, stepKey: 'captures' },
    orderBy: { order: 'asc' },
  });
  const used = existing.map((e) => e.stableId);
  let n = used.length + 1;
  const toCreate = generated.map((el, i) => {
    while (used.includes(`CAP-${String(n).padStart(2, '0')}`)) n++;
    const stableId = `CAP-${String(n).padStart(2, '0')}`;
    used.push(stableId);
    return {
      requestId,
      stepKey: 'captures',
      stableId,
      order: existing.length + i,
      data: JSON.stringify(applyCapturesDefaults(stableId, el.data)),
      status: 'A_VALIDER',
      source: 'agent',
    };
  });
  if (toCreate.length) await prisma.workflowElement.createMany({ data: toCreate });
  return listElements(requestId, 'captures');
}

/** Avertissement à afficher lorsqu'une offre a été ajoutée ou modifiée. */
export function warningForDiff(
  diff: { added: string[]; modified: string[] },
  includeAdded = true,
): string | null {
  const parts: string[] = [];
  if (diff.modified.length) {
    parts.push(`Offre(s) modifiée(s) : ${diff.modified.join(', ')} — leur architecture peut nécessiter une mise à jour (aucune mise à jour automatique lancée).`);
  }
  if (includeAdded && diff.added.length) {
    parts.push(`Nouvelle(s) offre(s) détectée(s) : ${diff.added.join(', ')} — création uniquement de l’architecture manquante.`);
  }
  return parts.join(' ') || null;
}

async function previousSteps(stepOrder: number, requestId: string): Promise<PreviousStep[]> {
  const steps = await prisma.workflowStep.findMany({
    where: { requestId, stepOrder: { lt: stepOrder } },
    orderBy: { stepOrder: 'asc' },
  });
  // Contexte ciblé : le document « Offres » suffit, les avatars sont passés
  // séparément en JSON structuré. Évite de saturer la fenêtre du modèle.
  return steps
    .filter((s) => s.stepKey === 'offres' && s.content)
    .map((s) => ({ title: s.title, content: clip(s.content || '', 16000) }));
}

/**
 * Première ouverture et ouvertures suivantes :
 * - génère uniquement les architectures manquantes (nouvelles offres) ;
 * - ne relance jamais celles qui existent ;
 * - signale les offres modifiées sans rien écraser.
 */
export async function runCapturesGeneration(
  requestId: string,
  createdById: string,
  action: 'initial' | 'generate-missing' | 'regenerate' = 'initial',
  body: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const { state, offers, captures, diff } = await loadCaptureStudy(requestId);
  const [request, step, avatars] = await Promise.all([
    prisma.request.findUnique({ where: { id: requestId }, include: { services: { orderBy: { order: 'asc' } } } }),
    prisma.workflowStep.findUnique({ where: { requestId_stepKey: { requestId, stepKey: 'captures' } } }),
    listElements(requestId, 'profile'),
  ]);
  if (!request) throw new Error('Demande introuvable');

  if (action === 'regenerate') {
    const stableId = String(body?.stableId || '');
    const target = captures.find((c) => c.stableId === stableId);
    const offer = offers.find((o) => o.stableId === String(target?.data.offreCible || ''));
    if (!target || !offer) return { skipped: true, state, reason: 'Architecture ou offre introuvable' };
    const previous = await previousSteps(step?.stepOrder ?? 4, requestId);
    const index = offers.findIndex((o) => o.stableId === offer.stableId) + 1;
    const generated = await generateCaptureForOffer(
      toAiContext(request),
      previous,
      offer,
      avatars,
      index,
      captures.map((c) => c.stableId),
    );
    if (!generated.element) return { skipped: true, state, apiError: generated.apiError };

    const modified = (target.humanModified || {}) as Record<string, true>;
    let protectedCount = 0;
    const nextData: ElementData = { ...generated.element.data };
    const proposed: Record<string, unknown> = {};
    for (const k of Object.keys(modified).filter((k) => modified[k])) {
      if (target.data[k] !== undefined) {
        nextData[k] = target.data[k];
        if (JSON.stringify(generated.element.data[k]) !== JSON.stringify(target.data[k])) proposed[k] = generated.element.data[k];
        protectedCount++;
      }
    }
    const updated = await prisma.workflowElement.update({
      where: { id: target.id },
      data: {
        data: JSON.stringify(nextData),
        previousData: JSON.stringify(target.data),
        proposedData: Object.keys(proposed).length ? JSON.stringify(proposed) : null,
        humanModified: JSON.stringify(modified),
        status: 'A_VALIDER',
        source: 'agent',
      },
    });
    const freshOffers = computeOffersSignatureMap(offers);
    const nextSignatures = { ...state.offerSignatures, [offer.stableId]: freshOffers[offer.stableId] };
    const saved = await saveCaptureStudy(requestId, {
      inputSignature: createHash('sha256').update(JSON.stringify(nextSignatures)).digest('hex').slice(0, 16),
      offerSignatures: nextSignatures,
      warning: protectedCount ? `${protectedCount} champ(s) modifié(s) à la main conservé(s).` : state.warning || null,
    }, createdById, 'agent');
    return {
      skipped: false,
      regenerated: updated.stableId,
      protectedCount,
      apiError: generated.apiError,
      state: saved.state,
      invalidated: saved.invalidated,
      controlBlocked: !captureControleValide(saved.state.controleFinal),
    };
  }

  const covered = new Set(captures.map((c) => String(c.data.offreCible || '')).filter(Boolean));
  const missing = offers.filter((o) => !covered.has(o.stableId));

  if (!missing.length) {
    const warning = warningForDiff(diff) || state.warning || null;
    let nextState = state;
    if (warning !== state.warning) {
      nextState = (await saveCaptureStudy(requestId, { warning }, createdById)).state;
    }
    return {
      skipped: true,
      state: nextState,
      diff,
      capturesCount: captures.length,
      warning: nextState.warning,
      controlBlocked: !captureControleValide(nextState.controleFinal),
    };
  }

  const previous = await previousSteps(step?.stepOrder ?? 4, requestId);
  const generated: StructuredElement[] = [];
  const errors: string[] = [];
  const usedIds = captures.map((c) => c.stableId);

  for (const offer of missing) {
    const index = offers.findIndex((o) => o.stableId === offer.stableId) + 1;
    const result = await generateCaptureForOffer(
      toAiContext(request),
      previous,
      offer,
      avatars,
      index,
      usedIds,
    );
    if (result.element) {
      generated.push(result.element);
      usedIds.push(result.element.stableId);
    }
    if (result.apiError) errors.push(result.apiError);
  }

  const liveSignatures = computeOffersSignatureMap(offers);
  const nextSignatures = { ...state.offerSignatures };
  for (const el of generated) {
    const target = String(el.data.offreCible || '');
    if (target) nextSignatures[target] = liveSignatures[target];
  }
  const inputSignature = createHash('sha256').update(JSON.stringify(nextSignatures)).digest('hex').slice(0, 16);
  const warnings = [
    ...errors,
    ...(warningForDiff(diff, false) ? [warningForDiff(diff, false)!] : []),
    ...(generated.length ? [] : ['Aucune architecture générée : complétez les espaces manuellement.']),
  ];
  const nextState: CaptureStudyStateData = {
    ...state,
    inputSignature,
    offerSignatures: nextSignatures,
    warning: warnings.join(' · ') || null,
  };
  await persistGeneratedCaptures(requestId, generated);
  const saved = await saveCaptureStudy(requestId, {
    inputSignature,
    offerSignatures: nextSignatures,
    warning: warnings.join(' · ') || null,
  }, createdById, 'agent');
  return {
    skipped: false,
    createdCount: generated.length,
    warning: saved.state.warning,
    apiError: errors.join(' · ') || undefined,
    state: saved.state,
    diff,
    invalidated: saved.invalidated,
    controlBlocked: !captureControleValide(saved.state.controleFinal),
  };
}

/** Met à jour l'état d'étude (signatures, contrôle final, avertissement) + version du document. */
export async function saveCaptureStudy(
  requestId: string,
  patch: {
    inputSignature?: string;
    offerSignatures?: Record<string, string>;
    controleFinal?: Record<string, ControleReponse>;
    warning?: string | null;
  },
  createdById?: string,
  source: 'manual' | 'agent' = 'manual',
): Promise<{
  state: CaptureStudyStateData;
  content: string;
  invalidated: { stepKey: string; title: string; stepOrder: number }[];
}> {
  let row = await prisma.captureStudyState.findUnique({ where: { requestId } });
  if (!row) {
    row = await prisma.captureStudyState.create({ data: { requestId } });
  }
  const updated = await prisma.captureStudyState.update({
    where: { id: row.id },
    data: {
      ...(patch.inputSignature !== undefined ? { inputSignature: patch.inputSignature } : {}),
      ...(patch.offerSignatures !== undefined ? { offerSignatures: JSON.stringify(patch.offerSignatures) } : {}),
      ...(patch.controleFinal !== undefined ? { controleJson: JSON.stringify(patch.controleFinal) } : {}),
      ...(patch.warning !== undefined ? { warning: patch.warning } : {}),
    },
  });
  const state: CaptureStudyStateData = {
    inputSignature: updated.inputSignature,
    offerSignatures: parseJson<Record<string, string>>(updated.offerSignatures, {}),
    controleFinal: parseJson<Record<string, ControleReponse>>(updated.controleJson, {}),
    warning: updated.warning,
    updatedAt: updated.updatedAt.toISOString(),
  };
  const elements = await listElements(requestId, 'captures');
  const content = renderCapturesDocument(state, elements);
  const synced = await syncStepContentFromElements(requestId, 'captures', source, createdById, {
    content,
    studyJson: JSON.stringify(state),
  });
  return { state, content, invalidated: synced.invalidated };
}
