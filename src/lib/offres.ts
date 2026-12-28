// Étape 3 « OFFRES » — Architecte des offres.
// Une offre par fiche avatar ciblée, dérivée de ses hésitations, enrichie des
// annonces concurrentes réellement pertinentes (Meta Ad Library, CA/US).

import { buildStepPrompt, callClaude, PreviousStep } from '@/lib/ai';
import { ELEMENT_CONFIGS, normalizeElements, renderElementsMarkdown, type StructuredElement } from '@/lib/elements';
import { collectOfferResearch, type OfferResearchResult } from '@/lib/offer-research';
import type { AiRequestContext } from '@/lib/request-context';

export type OffresGenerationResult = {
  content: string;
  elements: StructuredElement[];
  apiError?: string;
  warning?: string;
  research?: OfferResearchResult;
};

function clip(text: string, max: number): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function extractElementsList(raw: string): Record<string, unknown>[] | null {
  const stripped = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const tryParse = (s: string): Record<string, unknown>[] | null => {
    try {
      const json = JSON.parse(s);
      const list = Array.isArray(json) ? json : json?.elements;
      if (Array.isArray(list) && list.length && typeof list[0] === 'object' && list[0] !== null) {
        return list as Record<string, unknown>[];
      }
    } catch {
      /* ignore */
    }
    return null;
  };
  const direct = tryParse(stripped);
  if (direct) return direct;
  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start >= 0 && end > start) {
    const fromObj = tryParse(stripped.slice(start, end + 1));
    if (fromObj) return fromObj;
  }
  const s = stripped.indexOf('[');
  const e = stripped.lastIndexOf(']');
  if (s >= 0 && e > s) return tryParse(stripped.slice(s, e + 1));
  return null;
}

/** Construit le prompt de génération des offres à partir des avatars et de l'étude concurrentielle. */
export function buildOffresPrompt(
  request: AiRequestContext,
  previous: PreviousStep[],
  avatars: StructuredElement[],
  research: OfferResearchResult,
): string {
  const base = buildStepPrompt('offres', request, previous);
  const cfg = ELEMENT_CONFIGS.offres;
  const adsText = research.ads.length
    ? research.ads
        .map(
          (ad, i) =>
            `[${i + 1}] ${ad.pageName || 'Annonceur'} (${ad.avatarCible || 'avatar à préciser'}) — ` +
            `Offre: ${ad.offre || '—'} | Message: ${ad.message || clip(ad.body, 220) || '—'} | Angle: ${ad.angle || '—'}` +
            (ad.why ? ` | Pertinence: ${ad.why}` : ''),
        )
        .join('\n')
    : 'Aucune annonce concurrente réellement pertinente (même service + même problème d’avatar) disponible. Ne fabrique pas de référence concurrentielle.';

  const fieldList = cfg.fields
    .filter((f) => f.type !== 'file')
    .map((f) => `- ${f.key} : ${f.label}${f.type === 'repeatable' ? ' (tableau de chaînes, 0 à 2 entrées)' : ''}`)
    .join('\n');

  return `${base}

## Fiches avatars ciblées (source de vérité — ${avatars.length} fiche(s))
${renderElementsMarkdown('profile', avatars)}

## Étude concurrentielle — Meta Ad Library (marché nord-américain : Canada + États-Unis, annonces statiques)
Sources : ${research.sources.length ? research.sources.join(' · ') : 'aucune'}.
${research.notes.length ? research.notes.map((n) => `- ${n}`).join('\n') : ''}

Annonces retenues après vérification sémantique (même service et même problème d'avatar — jamais une simple correspondance de mots-clés) :
${adsText}

## Mission — Architecte des offres
Tu es l'« Architecte des offres ». Construis EXACTEMENT UNE offre par fiche avatar (${avatars.length} offre(s)), dans le même ordre que les fiches AV-01…, avec :
- avatarCible = l'identifiant stable EXACT de la fiche (ex. "AV-01"). Chaque avatar reçoit sa propre offre ; aucun avatar n'est ignoré, aucune offre surnuméraire.
- Les promesses (promesseDelai, promesseResultat, promesseBudget, promesseEfforts) sont DÉRIVÉES des hésitations réelles de la fiche (hesitationDelai, hesitationResultat, hesitationBudget, hesitationEfforts) et de sa situation désirée. Reprends ses mots et le niveau de conscience.
- Garantie : « Si tu n'obtiens pas [promesse] [dans tel délai], on [conséquence] si [condition] » — uniquement si une garantie est crédible et pertinente pour cet avatar.
- Bonus : « [Nom avec un bénéfice] (valeur de X $): [ce que c'est] + [l'hésitation qu'il règle] + [condition] » — uniquement si un bonus règle une hésitation identifiée.
- Lead Magnet : contenu offert en amont qui lève une hésitation préalable, uniquement si pertinent.
- Rareté / Urgence : uniquement si le service a une limite ou une date réelle et vérifiable ; urgence au format « [Ce qu'il obtient] si tu [action] avant le [date précise] ».
- Message global : message principal PERCUTANT et spécifique à cet avatar, dans SA langue (Français si la fiche est en Français, Anglais si elle est en Anglais).
- variantesMessage : 1 à 2 angles courts qui réutilisent des éléments précis de la fiche (problème formulé, préjugé, hésitation), dans la même langue.

Règles strictes :
- Laisse VIDES (ou tableaux vides) TOUS les champs / composants non pertinents pour cet avatar. Aucun élément non pertinent, aucun remplissage par défaut, aucune promesse inventée qui contredit le service ou les faits connus.
- Inspire-toi des annonces concurrentes pertinentes ci-dessus pour les offres/messages/angles qui parlent vraiment du même problème — sans les copier ni inventer de preuve.
- Pas de promesse de résultat absolu non vérifiable, pas de fausse rareté ni de fausse date.

Champs exacts autorisés par offre :
${fieldList}

Réponds UNIQUEMENT avec un objet JSON valide :
{"elements":[{"avatarCible":"AV-01", ...}]}
Ne produis PAS de "stableId" ni de "content" : les IDs O-01… sont attribués côté serveur.
Si le JSON risque d'être trop long, raccourcis les textes plutôt que de couper la réponse : elle doit rester un JSON complet terminé par }.`;
}

/**
 * Aligne le résultat IA sur les avatars : exactement une offre par fiche AV,
 * dans l'ordre des avatars, avec IDs stables O-01… et avatarCible exact.
 */
export function alignOffresToAvatars(
  raw: Record<string, unknown>[],
  avatars: StructuredElement[],
): StructuredElement[] {
  const validIds = new Set(avatars.map((a) => a.stableId));
  const byAvatar = new Map<string, Record<string, unknown>>();
  raw.forEach((item, index) => {
    const candidate = String(item.avatarCible || '').trim();
    const matched = validIds.has(candidate) ? candidate : avatars[index]?.stableId;
    if (!matched || byAvatar.has(matched)) return;
    byAvatar.set(matched, item);
  });

  const orderedRaw = avatars.map((av) => byAvatar.get(av.stableId) || { avatarCible: av.stableId });
  const normalized = normalizeElements('offres', orderedRaw, []);
  return normalized.map((el, i) => ({
    ...el,
    stableId: `O-${String(i + 1).padStart(2, '0')}`,
    order: i,
    data: { ...el.data, avatarCible: avatars[i].stableId },
  }));
}

export async function generateOffresStep(
  request: AiRequestContext & { companyName: string; services: Array<{ description: string }> },
  previous: PreviousStep[],
  avatars: StructuredElement[],
): Promise<OffresGenerationResult> {
  const research = await collectOfferResearch(
    { companyName: request.companyName, services: request.services },
    avatars,
  );

  if (!avatars.length) {
    return {
      content: '',
      elements: [],
      warning: research.warning,
      apiError: 'Aucune fiche avatar disponible : lancez d’abord l’étude de marché (étape « Services & avatars »).',
      research,
    };
  }

  if (!process.env.CLAUDE_API_KEY) {
    return {
      content: '',
      elements: alignOffresToAvatars([], avatars),
      apiError: 'Génération structurée indisponible (CLAUDE_API_KEY absente) : espaces d’offres créés par défaut.',
      warning: research.warning,
      research,
    };
  }

  const prompt = buildOffresPrompt(request, previous, avatars, research);
  let parsed: Record<string, unknown>[] | null = null;
  let apiError: string | undefined;

  try {
    parsed = extractElementsList(await callClaude(prompt, 16000));
    if (!parsed) {
      parsed = extractElementsList(
        await callClaude(
          `${prompt}\n\nIMPORTANT: ta réponse précédente n'était pas au format JSON attendu. Réponds EXACTEMENT avec {"elements":[{...}]}, un objet JSON unique, aucun texte autour.`,
          16000,
        ),
      );
    }
    if (!parsed) apiError = 'Réponse IA non exploitable (JSON illisible ou tronqué) : espaces d’offres créés par défaut.';
  } catch (error: any) {
    apiError = `Génération des offres impossible (${clip(error?.message || 'erreur IA', 160)}) : espaces d’offres créés par défaut.`;
  }

  const elements = alignOffresToAvatars(parsed || [], avatars);
  return {
    content: renderElementsMarkdown('offres', elements),
    elements,
    apiError,
    warning: research.warning,
    research,
  };
}
