import { prisma } from '@/lib/prisma';
import { buildStepPrompt, callClaude, generateStepArtifacts, PreviousStep } from '@/lib/ai';
import { toAiContext } from '@/lib/request-context';
import { cascadeInvalidation, createStepVersion } from '@/lib/versions';

/* ---------- Éléments structurés : avatars (AV), offres (O), captures (CAP), rédactions (AD) ---------- */

export const STRUCTURED_STEPS = ['offres', 'captures', 'redactions'] as const;
export type StructuredStepKey = (typeof STRUCTURED_STEPS)[number];

// Étapes dotées d'un panneau d'éléments. « profile » a des éléments (les avatars)
// mais son contenu reste le document d'étude de marché éditable — il n'est PAS
// dérivé des éléments (contrairement aux étapes structurées).
export const ELEMENT_STEP_KEYS = ['profile', 'offres', 'captures', 'redactions'] as const;
export type ElementStepKey = (typeof ELEMENT_STEP_KEYS)[number];

export function isStructuredStep(stepKey: string): stepKey is StructuredStepKey {
  return (STRUCTURED_STEPS as readonly string[]).includes(stepKey);
}

export function hasElements(stepKey: string): stepKey is ElementStepKey {
  return (ELEMENT_STEP_KEYS as readonly string[]).includes(stepKey);
}

export type ElementField = {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'list' | 'select' | 'file' | 'repeatable';
  placeholder?: string;
  options?: string[]; // pour select
  visibleWhen?: { key: string; is: string }; // affiché seulement si la valeur d'un autre champ correspond
};

export type ElementConfig = {
  prefix: string; // AV | O | CAP | AD
  singular: string;
  plural: string;
  fields: ElementField[];
  aiSpec: string;
};

export const ELEMENT_CONFIGS: Record<ElementStepKey, ElementConfig> = {
  profile: {
    prefix: 'AV',
    singular: 'Avatar',
    plural: 'Avatars',
    fields: [
      { key: 'serviceCible', label: '1. Service ciblé', type: 'text', placeholder: 'S-01' },
      { key: 'description', label: '2. Description de l’avatar', type: 'textarea', placeholder: 'Segment, situation, rôle dans la décision' },
      { key: 'langue', label: '3. Langue de l’avatar', type: 'select', options: ['Français', 'Anglais'] },
      { key: 'contraintes', label: '4. Contraintes spécifiques au périmètre couvert', type: 'textarea', placeholder: 'Zone principale / secondaires / limites de couverture' },
      { key: 'probleme', label: '5. Problème (un seul, permanent)', type: 'textarea', placeholder: 'Un seul problème précis que le service peut régler' },
      { key: 'problemeFormule', label: '6. Comment ils formulent le problème (mots pour mots)', type: 'textarea', placeholder: '[CITATION P-xx] « … » ou [HYPOTHÈSE] …' },
      { key: 'solution', label: '7. Description de la solution (service)', type: 'textarea', placeholder: 'Comment le service résout concrètement ce problème' },
      { key: 'concurrents', label: '8. Services concurrents qui peuvent régler le même problème', type: 'list', placeholder: 'Concurrent 1, Concurrent 2' },
      { key: 'clientele', label: '9. Type de clientèle', type: 'select', options: ['Services aux particuliers', 'Services aux entreprises'] },
      {
        key: 'conscience',
        label: '10. Niveau de conscience',
        type: 'select',
        options: [
          'Inconscient du problème',
          'Conscient du problème, inconscient de la solution',
          'Conscient de la solution (s’informe)',
          'Conscient de l’offre (prêt à acheter)',
        ],
      },
      { key: 'passageConscience', label: '11. Comment le faire passer jusqu’au niveau « Prêt à acheter »', type: 'textarea', placeholder: 'Une étape par niveau restant + message' },
      { key: 'situationDesiree', label: '12. Situation désirée (objectif)', type: 'textarea' },
      { key: 'situationFormulee', label: '13. Comment ils formulent leur situation désirée (mots pour mots)', type: 'textarea', placeholder: '[CITATION P-xx] « … » ou [HYPOTHÈSE] …' },
      { key: 'histoire', label: '14. Ce qui s’est passé pour qu’il se retrouve dans cette situation', type: 'textarea', placeholder: 'Les causes (le problème permanent, distinct du déclencheur)' },
      { key: 'sentiment', label: '15. Comment il se sent par rapport à ça (mots pour mots)', type: 'textarea', placeholder: '[CITATION P-xx] « … » ou [HYPOTHÈSE] …' },
      { key: 'croyance', label: '16. Qu’est-ce qu’il pense qui va régler ça', type: 'textarea' },
      { key: 'realite', label: '17. Qu’est-ce qui va réellement le régler', type: 'textarea' },
      { key: 'prejuges', label: '18. Préjugés des prospects par rapport au service (mots pour mots)', type: 'textarea', placeholder: '[CITATION P-xx] « … » ou [HYPOTHÈSE] …' },
      { key: 'hesitationDelai', label: '19. Hésitations sur le délai', type: 'textarea', placeholder: 'Hésitation + réponse honnête' },
      { key: 'hesitationResultat', label: '20. Hésitations sur le résultat', type: 'textarea', placeholder: 'Hésitation + réponse honnête' },
      { key: 'hesitationBudget', label: '21. Hésitations sur le budget', type: 'textarea', placeholder: 'Hésitation + réponse honnête' },
      { key: 'hesitationEfforts', label: '22. Hésitations sur les efforts', type: 'textarea', placeholder: 'Hésitation + réponse honnête' },
      { key: 'typeProspect', label: '23. Type de prospect visé', type: 'select', options: ['En recherche', 'Compare les prestataires', 'A abandonné son projet', 'Ne cherche pas encore'] },
      { key: 'zonesConcernees', label: '24. Zones concernées', type: 'textarea', placeholder: 'Principale, secondaires, différences utiles' },
      { key: 'evenementDeclencheur', label: '25. Événement déclencheur', type: 'textarea', placeholder: 'Catégorie + description (distinct du problème permanent)' },
      { key: 'solutionsEssayees', label: '26. Solutions déjà essayées et raison de l’échec', type: 'textarea' },
      { key: 'refus', label: '27. Ce qu’il refuse désormais de faire', type: 'textarea' },
      { key: 'convaincre', label: '28. Ce qui pourrait le convaincre de changer', type: 'textarea' },
      { key: 'motsCles', label: '29. Mots-clés associés', type: 'list', placeholder: 'expression (intention : S’informer / Comparer / Acheter)' },
      { key: 'score', label: '30. Score', type: 'text', placeholder: 'D_/5 + F_/5 + I_/5 + A_/5 = _/20' },
      { key: 'preuvesUtilisees', label: '31. Preuves utilisées', type: 'textarea', placeholder: 'P-xx, P-xx…' },
      { key: 'niveauConfiance', label: '32. Niveau de confiance', type: 'select', options: ['Élevé', 'Moyen', 'Faible'] },
      { key: 'raisonConfiance', label: '33. Raison de ce niveau', type: 'textarea' },
      { key: 'aVerifier', label: '34. À vérifier auprès de vrais clients', type: 'list', placeholder: '3 questions à poser' },
      { key: 'contexteSupplementaire', label: 'Contexte supplémentaire', type: 'textarea', placeholder: 'Hypothèses, éléments [HORS ZONE] / [À COMPLÉTER], notes' },
      { key: 'contextePdf', label: 'Contexte supplémentaire — document PDF', type: 'file' },
    ],
    aiSpec:
      'RÔLE : chercheur client (Customer Research) et stratège marketing pour entreprises de services. ' +
      '1 fiche = 1 segment = 1 seul problème permanent = 1 langue. ' +
      'Preuves : étiquette chaque extrait [CITATION P-xx] (texte exact, langue d’origine, URL enregistrée), [TRADUCTION P-xx], [RÉSUMÉ P-xx] ou [HYPOTHÈSE]. ' +
      'Un résumé d’avis n’est pas une citation ; une phrase générée n’est jamais une citation ; pas d’URL/document vérifiable = pas de [CITATION]. ' +
      'Champs « mots pour mots » (problemeFormule, situationFormulee, sentiment, prejuges) : citations d’abord ; à défaut [HYPOTHÈSE] clairement séparées. ' +
      'Sépare toujours problème permanent (5) et événement déclencheur (25). Hésitations = hésitation + réponse honnête. ' +
      'Score (30) : DOULEUR/5 + FRÉQUENCE OBSERVÉE/5 + INTENTION D’ACHAT/5 + ADÉQUATION/5 = /20, justifié par P-xx (sans preuve : 1 pour D/F/I). Adéquation 1-2 = problème écarté. ' +
      'Canal suggéré : Intention 4-5 → Google Ads/SEO local ; Douleur 4-5 avec Intention 1-3 → Facebook Ads. ' +
      'Confiance (32-33) : Élevé (>=5 sources, >=2 types, dont une dans la zone et une C2/C3/C4) ; Moyen (>=2 sources) ; Faible (0-1 source ou surtout [HYPOTHÈSE]). ' +
      'Langue : si l’entreprise cible FR et EN, DEUX fiches PAR problème (même problème, une en Français, une en Anglais — recherche d’expressions refaite, pas une traduction). ' +
      'Champs autorisés : ' +
      'serviceCible, description, langue ("Français"|"Anglais"), contraintes, probleme, problemeFormule, solution, concurrents (liste), ' +
      'clientele ("Services aux particuliers"|"Services aux entreprises"), conscience (valeur exacte parmi les 4 niveaux), passageConscience, ' +
      'situationDesiree, situationFormulee, histoire, sentiment, croyance, realite, prejuges, ' +
      'hesitationDelai, hesitationResultat, hesitationBudget, hesitationEfforts, ' +
      'typeProspect ("En recherche"|"Compare les prestataires"|"A abandonné son projet"|"Ne cherche pas encore"), zonesConcernees, evenementDeclencheur, ' +
      'solutionsEssayees, refus, convaincre, motsCles (liste), score, preuvesUtilisees, niveauConfiance ("Élevé"|"Moyen"|"Faible"), raisonConfiance, aVerifier (liste), contexteSupplementaire. ' +
      'Ne produis PAS "contextePdf". Info introuvable = [À COMPLÉTER]. Aucune invention de fait, de prix ou d’URL.',
  },
  offres: {
    prefix: 'O',
    singular: 'Offre',
    plural: 'Offres',
    fields: [
      { key: 'avatarCible', label: '* Avatar ciblé', type: 'text', placeholder: 'AV-01' },
      { key: 'promesseDelai', label: 'Promesse de délai', type: 'textarea', placeholder: 'Délai concret issu de l’hésitation sur le délai' },
      { key: 'promesseResultat', label: 'Promesse de résultat', type: 'textarea', placeholder: 'Résultat concret issu de l’hésitation sur le résultat' },
      { key: 'promesseBudget', label: 'Promesse sur le budget', type: 'textarea', placeholder: 'Ce qui rassure sur le coût / la transparence budgétaire' },
      { key: 'promesseEfforts', label: 'Promesse sur les efforts à fournir / contraintes', type: 'textarea', placeholder: 'Ce que le client n’a pas à faire, ou les contraintes levées' },
      {
        key: 'garantie',
        label: 'Garantie',
        type: 'repeatable',
        placeholder: 'Si tu n’obtiens pas [promesse] [dans tel délai], on [conséquence] si [condition]',
      },
      {
        key: 'bonus',
        label: 'Bonus',
        type: 'repeatable',
        placeholder: '[Nom avec un bénéfice] (valeur de X $): [ce que c’est] + [l’hésitation qu’il règle] + [condition]',
      },
      { key: 'leadMagnet', label: 'Lead Magnet', type: 'repeatable', placeholder: 'Contenu offert qui règle une hésitation préalable (ex : guide, checklist, comparatif)' },
      { key: 'rarete', label: 'Rareté', type: 'textarea', placeholder: 'Limite réelle et vérifiable (places, créneaux, stock)' },
      { key: 'urgence', label: 'Urgence', type: 'textarea', placeholder: '[Ce qu’il obtient] si tu [action] avant le [date précise]' },
      { key: 'messageGlobal', label: '* Message global', type: 'textarea', placeholder: 'Message principal, concret et ciblé pour cet avatar' },
      {
        key: 'variantesMessage',
        label: 'Variante courte du message avec des éléments ciblés',
        type: 'repeatable',
        placeholder: 'Angle court ciblant le problème formulé, un préjugé ou une hésitation',
      },
    ],
    aiSpec:
      'UNE offre PAR fiche avatar ciblée (autant d’offres que d’avatars, dans le même ordre) ; ' +
      'avatarCible = identifiant stable de la fiche ("AV-01", "AV-02"… ; par défaut aligné sur le numéro de l’offre : O-01 → AV-01). ' +
      'Champs : avatarCible (obligatoire), promesseDelai, promesseResultat, promesseBudget, promesseEfforts, ' +
      'garantie (tableau de chaînes : « Si tu n’obtiens pas [promesse] [dans tel délai], on [conséquence] si [condition] »), ' +
      'bonus (tableau : « [Nom avec un bénéfice] (valeur de X $): [ce que c’est] + [l’hésitation qu’il règle] + [condition] »), ' +
      'leadMagnet (tableau), rarete, urgence (« [Ce qu’il obtient] si tu [action] avant le [date précise] »), ' +
      'messageGlobal (obligatoire), variantesMessage (tableau d’angles courts avec des éléments ciblés de la fiche). ' +
      'Dérive chaque promesse des hésitations réelles de la fiche avatar (hesitationDelai, hesitationResultat, hesitationBudget, hesitationEfforts) et de sa situation désirée. ' +
      'Ne remplis QUE les composants pertinents pour cet avatar : laisse VIDES les champs et tableaux non pertinents. ' +
      'Aucun élément non pertinent, aucune promesse inventée qui contredit le service ou les faits connus.',
  },
  captures: {
    prefix: 'CAP',
    singular: 'Architecture de capture',
    plural: 'Captures',
    fields: [
      { key: 'offreCible', label: 'Offre ciblée', type: 'text', placeholder: 'O-01' },
      { key: 'type', label: 'Type d’architecture', type: 'select', options: ['Facebook Lead Form', 'Tunnel de vente'] },
      { key: 'questionsFormulaire', label: 'Questions du formulaire d’opt-in', type: 'list', placeholder: 'Nom, Email, Téléphone' },
      { key: 'headlineOptin', label: 'Headline de l’opt-in', type: 'text', placeholder: 'Titre de la page / du formulaire' },
      { key: 'bodyOptin', label: 'Body de l’opt-in', type: 'textarea', placeholder: 'Texte d’accompagnement de l’opt-in' },
      { key: 'ctaOptin', label: 'CTA de l’opt-in', type: 'text', placeholder: 'Ex : Recevoir mon offre' },
      { key: 'headlineReservation', label: 'Headline de la page de réservation', type: 'text', visibleWhen: { key: 'type', is: 'Tunnel de vente' } },
      { key: 'bodyReservation', label: 'Body de la page de réservation', type: 'textarea', visibleWhen: { key: 'type', is: 'Tunnel de vente' } },
      { key: 'ctaReservation', label: 'CTA de la page de réservation', type: 'text', visibleWhen: { key: 'type', is: 'Tunnel de vente' } },
      { key: 'scriptVsl', label: 'Script de la VSL de la page de réservation', type: 'textarea', visibleWhen: { key: 'type', is: 'Tunnel de vente' } },
    ],
    aiSpec:
      'UNE architecture de capture PAR offre (offreCible = "O-01", "O-02"... aligné sur le numéro de l’élément). ' +
      'Chaque architecture a: offreCible, type ("Facebook Lead Form" ou "Tunnel de vente"), questionsFormulaire (liste), headlineOptin, bodyOptin, ctaOptin, ' +
      'headlineReservation, bodyReservation, ctaReservation, scriptVsl. ' +
      'Si type = "Facebook Lead Form": remplis les questions et l’opt-in (Hook/Body/CTA), et laisse headlineReservation/bodyReservation/ctaReservation/scriptVsl VIDES. ' +
      'Si type = "Tunnel de vente": remplis l’opt-in complet ET la booking page (headline, body, CTA) avec le script de la VSL.',
  },
  redactions: {
    prefix: 'AD',
    singular: 'Publicité',
    plural: 'Rédactions',
    fields: [
      { key: 'platform', label: 'Plateforme', type: 'select', options: ['Facebook/Instagram', 'Google'] },
      { key: 'offreCible', label: 'Offre ciblée', type: 'text', placeholder: 'O-01' },
      { key: 'captureCible', label: 'Capture ciblée', type: 'text', placeholder: 'CAP-01' },
      { key: 'titre', label: 'Titre', type: 'text', placeholder: 'Titre de la publicité' },
      { key: 'textePrincipal', label: 'Texte principal', type: 'textarea', placeholder: 'Corps de la publicité' },
      { key: 'cta', label: 'CTA', type: 'text', placeholder: 'Ex : En savoir plus' },
    ],
    aiSpec:
      'Chaque publicité a: platform ("Facebook/Instagram" ou "Google"), offreCible (stableId de l’offre, ex "O-01"), ' +
      'captureCible (stableId de l’architecture de capture, ex "CAP-01"), titre, textePrincipal, cta. ' +
      'Respecte la traçabilité: chaque pub cite l’offre et la capture réellement employées. ' +
      'Réponds avec au moins 2 publicités Facebook/Instagram et 1 Google.',
  },
};

/** Champs visibles pour la valeur actuelle d'un autre champ (ex. réservation si Tunnel de vente). */
export function isFieldVisible(field: ElementField, data: Record<string, unknown>): boolean {
  if (!field.visibleWhen) return true;
  return data[field.visibleWhen.key] === field.visibleWhen.is;
}

export type ElementData = Record<string, unknown>;

export type StructuredElement = {
  id: string;
  stableId: string;
  order: number;
  data: ElementData;
  previousData: ElementData | null;
  status: string; // A_VALIDER | VALIDATED
  source: string; // agent | human | regenerate
};

function parseData(json: string | null): ElementData {
  if (!json) return {};
  try {
    const v = JSON.parse(json);
    return v && typeof v === 'object' ? (v as ElementData) : {};
  } catch {
    return {};
  }
}

function toElement(row: {
  id: string;
  stableId: string;
  order: number;
  data: string;
  previousData: string | null;
  status: string;
  source: string;
}): StructuredElement {
  return {
    id: row.id,
    stableId: row.stableId,
    order: row.order,
    data: parseData(row.data),
    previousData: row.previousData ? parseData(row.previousData) : null,
    status: row.status,
    source: row.source,
  };
}

export async function listElements(requestId: string, stepKey: ElementStepKey): Promise<StructuredElement[]> {
  const rows = await prisma.workflowElement.findMany({
    where: { requestId, stepKey },
    orderBy: { order: 'asc' },
  });
  return rows.map(toElement);
}

/** Prochain ID stable libre : AV-01, O-01, CAP-01… en conservant les IDs existants (traçabilité). */
function nextStableId(existing: string[], prefix: string): string {
  const used = new Set(existing);
  let n = 1;
  while (used.has(`${prefix}-${String(n).padStart(2, '0')}`)) n++;
  return `${prefix}-${String(n).padStart(2, '0')}`;
}

/**
 * « Service ciblé » par défaut des avatars : entrée par défaut du numéro de
 * l'élément (AV-03 → S-03), recadrée au nombre de services existants.
 */
export async function defaultServiceCible(requestId: string, stableId: string): Promise<string> {
  const n = parseInt(stableId.replace(/^AV-/, ''), 10) || 1;
  const count = await prisma.service.count({ where: { requestId } });
  const idx = Math.max(1, Math.min(n, Math.max(count, 1)));
  return `S-${String(idx).padStart(2, '0')}`;
}

/**
 * Défauts serveur des fiches avatars (AV) : « Service ciblé » aligné sur le
 * numéro de l'élément (AV-03 → S-03, recadré au nombre de services) et « Langue »
 * déduite des langues ciblées par la demande. Appliqué AVANT le contrôle de vide
 * pour qu'une fiche vierge crée bien l'élément.
 */
export async function applyProfileDefaults(
  requestId: string,
  stableId: string,
  data: ElementData,
): Promise<ElementData> {
  const out: ElementData = { ...data };
  if (!out.serviceCible) out.serviceCible = await defaultServiceCible(requestId, stableId);
  if (!out.langue) {
    const request = await prisma.request.findUnique({
      where: { id: requestId },
      select: { languages: true },
    });
    const languages = String(request?.languages || '').toUpperCase();
    out.langue = languages.includes('EN') && !languages.includes('FR') ? 'Anglais' : 'Français';
  }
  return out;
}

/**
 * Nettoyage serveur des données d'un élément : seuls les champs autorisés et
 * visibles sont conservés, valeurs non vides. Partagé par les routes POST/PATCH.
 */
export function cleanElementData(stepKey: ElementStepKey, raw: Record<string, unknown>): ElementData {
  const cfg = ELEMENT_CONFIGS[stepKey];
  const cleaned: ElementData = {};
  for (const f of cfg.fields) {
    const value = raw[f.key];
    if (value === undefined || value === null || value === '') continue;
    if (f.type === 'list' || f.type === 'repeatable') {
      const arr = Array.isArray(value)
        ? value
        : String(value).split(f.type === 'repeatable' ? /\r?\n|\|\|/ : /[,;]+/);
      const list = arr.map((v) => String(v).trim()).filter(Boolean);
      if (list.length) cleaned[f.key] = list;
    } else {
      cleaned[f.key] = String(value).trim();
    }
  }
  for (const f of cfg.fields) {
    if (f.visibleWhen && !isFieldVisible(f, cleaned)) delete cleaned[f.key];
  }
  return cleaned;
}

/**
 * Défauts serveur des offres (O) : « Avatar ciblé » aligné sur le numéro de
 * l'élément (O-03 → AV-03), recadré au nombre de fiches avatars existantes.
 */
export async function applyOffresDefaults(
  requestId: string,
  stableId: string,
  data: ElementData,
): Promise<ElementData> {
  const out: ElementData = { ...data };
  if (!out.avatarCible) {
    const avatars = await listElements(requestId, 'profile');
    const n = parseInt(stableId.replace(/^O-/, ''), 10) || 1;
    const idx = Math.max(1, Math.min(n, Math.max(avatars.length, 1)));
    out.avatarCible = `AV-${String(idx).padStart(2, '0')}`;
  }
  return out;
}

/** Rend le Markdown de l'étape à partir de ses éléments (source de vérité : les éléments). */
export function renderElementsMarkdown(stepKey: ElementStepKey, elements: StructuredElement[]): string {
  const cfg = ELEMENT_CONFIGS[stepKey];
  const lines: string[] = [`# ${cfg.plural}`, ''];

  for (const el of elements) {
    lines.push(`## ${el.stableId} — ${elementTitle(el)}`, '');
    for (const f of cfg.fields) {
      if (!isFieldVisible(f, el.data)) continue;
      const value = el.data[f.key];
      if (value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)) continue;
      const text = Array.isArray(value)
        ? f.type === 'repeatable'
          ? `\n${value.map((v) => `  - ${v}`).join('\n')}`
          : value.join(', ')
        : String(value);
      lines.push(`- **${f.label}** : ${text}`);
    }
    if (el.status !== 'VALIDATED') lines.push('- **Statut** : À valider');
    lines.push('');
  }

  return lines.join('\n').trim();
}

export function elementTitle(el: StructuredElement): string {
  const candidate =
    el.data.messageGlobal || el.data.nom || el.data.titre || el.data.probleme || el.data.headlineOptin || el.data.statement || el.data.label || el.data.title ||
    (el.data.offreCible ? `Capture ${el.data.offreCible}` : '') ||
    (el.data.avatarCible ? `Offre pour ${el.data.avatarCible}` : '');
  return typeof candidate === 'string' && candidate.trim()
    ? candidate.trim().replace(/\s+/g, ' ').slice(0, 90)
    : el.stableId;
}

/* ---------- Normalisation des sorties IA ---------- */

type RawElement = Partial<Record<string, unknown>>;

export function normalizeElements(
  stepKey: ElementStepKey,
  raw: RawElement[],
  existingIds: string[],
  forceStableId?: string,
): StructuredElement[] {
  const cfg = ELEMENT_CONFIGS[stepKey];
  const taken = [...existingIds];
  return raw.map((item, index) => {
    const data: ElementData = {};
    for (const f of cfg.fields) {
      if (f.type === 'file') continue; // documents téléversés : jamais générés par l'IA
      const value = item[f.key];
      if (value === undefined || value === null) continue;
      if (f.type === 'list' || f.type === 'repeatable') {
        const list = Array.isArray(value)
          ? value.map((v) => String(v).trim()).filter(Boolean)
          : String(value).split(f.type === 'repeatable' ? /\r?\n|\|\|/ : /[,;]+/).map((v) => v.trim()).filter(Boolean);
        if (list.length) data[f.key] = list;
      } else {
        const text = String(value).trim();
        if (text) data[f.key] = text;
      }
    }
    const stableId = forceStableId || nextStableId(taken, cfg.prefix);
    taken.push(stableId);
    // Captures : « Offre ciblée » = entrée par défaut du numéro de l'élément (CAP-03 → O-03).
    if (stepKey === 'captures' && !data.offreCible) {
      data.offreCible = stableId.replace(/^CAP-/, 'O-');
    }
    // Offres : « Avatar ciblé » = entrée par défaut du numéro de l'élément (O-03 → AV-03).
    if (stepKey === 'offres' && !data.avatarCible) {
      data.avatarCible = stableId.replace(/^O-/, 'AV-');
    }
    return {
      id: `gen-${index}`,
      stableId,
      order: index,
      data,
      previousData: null,
      status: 'A_VALIDER',
      source: 'agent',
    };
  });
}

function stripFences(text: string) {
  return text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
}

/** Extrait un objet JSON d'une réponse IA même si du texte l'entoure. */
function extractJson<T>(text: string): T | null {
  const stripped = stripFences(text);
  try {
    return JSON.parse(stripped) as T;
  } catch {
    const start = stripped.indexOf('{');
    const end = stripped.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(stripped.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

/** Trouve la liste d'éléments quel que soit le wrapper ({elements:[...]}, {offers:[...]}, [...]). */
function extractElementsList(raw: string): RawElement[] | null {
  const json = extractJson<unknown>(raw);
  if (json && typeof json === 'object') {
    if (Array.isArray(json) && json.length && typeof json[0] === 'object' && json[0] !== null) {
      return json as RawElement[];
    }
    for (const value of Object.values(json as Record<string, unknown>)) {
      if (Array.isArray(value) && value.length && typeof value[0] === 'object' && value[0] !== null && !Array.isArray(value[0])) {
        return value as RawElement[];
      }
    }
  }
  // Dernier recours : premier tableau [...] contenant des objets.
  const s = raw.indexOf('[');
  const e = raw.lastIndexOf(']');
  if (s !== -1 && e > s) {
    try {
      const arr = JSON.parse(raw.slice(s, e + 1));
      if (Array.isArray(arr) && arr.length && typeof arr[0] === 'object' && arr[0] !== null) return arr as RawElement[];
    } catch {
      /* ignore */
    }
  }
  return null;
}

/* ---------- Génération IA d'une étape structurée (1 appel : contenu + éléments) ---------- */

type AiContext = {
  companyName: string;
  service: string;
  region: string;
  extraContext?: string | null;
  mainTypography?: string | null;
  secondaryTypography?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  logoPath?: string | null;
};

export async function generateStructuredStep(
  stepKey: StructuredStepKey,
  request: AiContext,
  previous: PreviousStep[],
): Promise<{ content: string; elements: StructuredElement[]; apiError?: string }> {
  const cfg = ELEMENT_CONFIGS[stepKey];
  const basePrompt = buildStepPrompt(stepKey, request, previous);
  const prompt = `${basePrompt}

RÉPONSE OBLIGATOIRE — réponds UNIQUEMENT avec un objet JSON valide (sans texte autour, sans balises Markdown) de la forme:
{"elements":[{...}, {...}]}

Spécification des éléments (${cfg.plural}):
${cfg.aiSpec}

Champs autorisés par élément : ${cfg.fields.filter((f) => f.type !== 'file').map((f) => f.key + (f.type === 'repeatable' ? ' (tableau de chaînes)' : '')).join(', ')}.
Ne produis PAS de champ "content" ni de "stableId" : les IDs et le rendu sont générés côté serveur.
Contraintes de contenu : ${
    stepKey === 'offres'
      ? 'écris chaque offre dans la langue de l’avatar ciblé (Français ou Anglais),'
      : 'écris en français,'
  } sois concret et spécifique au client, aucune banalité.`;

  if (!process.env.CLAUDE_API_KEY) {
    const fallback = await generateStepArtifacts(stepKey, request, previous);
    return { content: fallback.content, elements: [], apiError: 'Génération structurée indisponible (clé API absente).' };
  }

  let parsed: RawElement[] | null = null;
  let apiError: string | undefined;
  let raw = '';
  try {
    raw = await callClaude(prompt, 12000);
    parsed = extractElementsList(raw);
    if (!parsed) {
      // Retry : rappel strict du format attendu.
      raw = await callClaude(
        `${prompt}\n\nIMPORTANT: ta réponse précédente n'était pas au format attendu. Réponds EXACTEMENT avec {"elements":[{...}]} — un objet JSON unique, aucun autre texte, aucun Markdown.`,
        12000,
      );
      parsed = extractElementsList(raw);
    }
    if (!parsed) {
      apiError = `Réponse IA non exploitable (format attendu {"elements":[...]}). Extrait: ${raw.slice(0, 200).replace(/\s+/g, ' ')}`;
    }
  } catch (error: any) {
    apiError = error?.message || 'Erreur IA inconnue';
  }

  if (!parsed) {
    // Repli : génération Markdown classique, sans éléments structurés.
    const fallback = await generateStepArtifacts(stepKey, request, previous);
    return { content: fallback.content, elements: [], apiError };
  }

  const elements = normalizeElements(stepKey, parsed, []);
  return { content: renderElementsMarkdown(stepKey, elements), elements, apiError };
}

/* ---------- Régénération ciblée d'un seul élément (ne touche pas aux autres) ---------- */

export async function regenerateElement(
  requestId: string,
  stepKey: ElementStepKey,
  elementId: string,
): Promise<{ element: StructuredElement | null; error?: string; invalidated?: { stepKey: string; title: string; stepOrder: number }[] }> {
  const element = await prisma.workflowElement.findFirst({
    where: { id: elementId, requestId, stepKey },
  });
  if (!element) return { element: null, error: 'Élément introuvable' };

  const cfg = ELEMENT_CONFIGS[stepKey];
  const siblings = await listElements(requestId, stepKey);
  const request = await prisma.request.findUnique({
    where: { id: requestId },
    include: { services: { orderBy: { order: 'asc' } } },
  });
  if (!request) return { element: null, error: 'Demande introuvable' };
  const ctx = toAiContext(request);

  const steps = await prisma.workflowStep.findMany({
    where: { requestId },
    orderBy: { stepOrder: 'asc' },
  });
  const previous = steps
    .filter((s) => s.stepOrder < (steps.find((x) => x.stepKey === stepKey)?.stepOrder ?? 0) && s.content)
    .map((s) => ({ title: s.title, content: s.content }));

  const prompt = `Contexte client:
- Compagnie: ${ctx.companyName}
- Service: ${ctx.service}
- Région: ${ctx.region}
- Contexte: ${ctx.extraContext || 'N/A'}

Étapes précédentes:
${previous.map((p) => `### ${p.title}\n${p.content}`).join('\n\n') || 'Aucune'}

Tu es l'agent "${WORKFLOW_AGENT_LABELS[stepKey] || 'responsable de cette étape'}". Tu dois régénérer UN SEUL élément de type ${cfg.singular} (ID stable ${element.stableId}) sans en modifier aucun autre.

Élément actuel à régénérer:
${JSON.stringify(parseData(element.data), null, 2)}

Autres éléments de l'étape (pour cohérence, ne les réécris pas):
${siblings
  .filter((s) => s.stableId !== element.stableId)
  .map((s) => `- ${s.stableId} : ${elementTitle(s)}`)
  .join('\n') || 'Aucun'}

RÉPONSE OBLIGATOIRE — UNIQUEMENT un objet JSON valide:
{"data":{...}}
Champs autorisés : ${cfg.fields.filter((f) => f.type !== 'file').map((f) => f.key).join(', ')}.
${stepKey === 'profile' ? `Spec de la fiche avatar : ${cfg.aiSpec}\nÉcris cette fiche dans LA LANGUE de l'élément (« ${String(parseData(element.data).langue || 'Français')} »), en respectant les étiquettes de preuve [CITATION P-xx] / [TRADUCTION P-xx] / [RÉSUMÉ P-xx] / [HYPOTHÈSE] et en ne changeant ni le problème permanent, ni l'événement déclencheur, ni la langue.` : stepKey === 'offres' ? `Spec de l'offre : ${cfg.aiSpec}\nÉcris dans la langue de l'avatar ciblé, sans inventer de promesse.` : 'Écris en français, concret et spécifique au client.'}`;

  let data: ElementData;
  try {
    const raw = await callClaude(prompt, stepKey === 'profile' ? 10000 : 4000);
    const json = extractJson<{ data?: unknown } | RawElement>(raw);
    const source = (json && typeof json === 'object' && 'data' in (json as any) && (json as any).data && typeof (json as any).data === 'object'
      ? (json as any).data
      : json) as RawElement;
    // ID stable forcé : les défauts (Offre ciblée / Service ciblé) sont dérivés
    // du VRAI numéro de l'élément, jamais d'un ID temporaire.
    const [normalized] = normalizeElements(stepKey, [source], [element.stableId], element.stableId);
    normalized.stableId = element.stableId;
    data = normalized.data;
    if (stepKey === 'profile') data = await applyProfileDefaults(requestId, element.stableId, data);
    if (stepKey === 'offres') data = await applyOffresDefaults(requestId, element.stableId, data);
    if (!Object.keys(data).length) throw new Error('Objet vide');
  } catch (error: any) {
    return { element: null, error: `Régénération impossible : ${error?.message || 'erreur IA'}` };
  }

  const updated = await prisma.workflowElement.update({
    where: { id: element.id },
    data: {
      data: JSON.stringify(data),
      previousData: element.data, // l'entrée précédente reste consultable
      status: 'A_VALIDER',
      source: 'regenerate',
    },
  });

  const synced = await syncStepContentFromElements(requestId, stepKey, 'agent');
  return { element: toElement(updated), invalidated: synced.invalidated };
}

const WORKFLOW_AGENT_LABELS: Record<string, string> = {
  profile: 'Architecte de l’avatar client',
  offres: 'Architecte des offres',
  captures: 'Architecte des captures',
  redactions: 'Agent responsable de la rédaction des publicités',
};

/**
 * Repli de l'étape OFFRES : crée UN espace d'offre PAR avatar ciblé
 * (les offres sont créées par défaut, à compléter/valider par l'humain).
 */
export async function createDefaultOfferSpaces(requestId: string): Promise<StructuredElement[]> {
  const avatars = await listElements(requestId, 'profile');
  const existing = await listElements(requestId, 'offres');
  if (!avatars.length || existing.length) return existing;

  const created: StructuredElement[] = [];
  for (let i = 0; i < avatars.length; i++) {
    const stableId = `O-${String(i + 1).padStart(2, '0')}`;
    const row = await prisma.workflowElement.create({
      data: {
        requestId,
        stepKey: 'offres',
        stableId,
        order: i,
        data: JSON.stringify({ avatarCible: avatars[i].stableId }),
        status: 'A_VALIDER',
        source: 'agent',
      },
    });
    created.push(toElement(row));
  }
  return created;
}

/**
 * Repli de l'étape CAPTURES : crée une espace de capture PAR offre
 * (« toutes les architectures ont leur espace créé ») si l'IA n'a rien renvoyé.
 */
export async function createDefaultCaptureSpaces(requestId: string): Promise<StructuredElement[]> {
  const offers = await listElements(requestId, 'offres');
  const existing = await listElements(requestId, 'captures');
  if (!offers.length || existing.length) return existing;

  const created: StructuredElement[] = [];
  for (let i = 0; i < offers.length; i++) {
    const stableId = `CAP-${String(i + 1).padStart(2, '0')}`;
    const row = await prisma.workflowElement.create({
      data: {
        requestId,
        stepKey: 'captures',
        stableId,
        order: i,
        data: JSON.stringify({ offreCible: `O-${String(i + 1).padStart(2, '0')}`, type: 'Facebook Lead Form' }),
        status: 'A_VALIDER',
        source: 'agent',
      },
    });
    created.push(toElement(row));
  }
  return created;
}

/* ---------- Synchronisation du contenu Markdown de l'étape + version + cascade ---------- */

export async function syncStepContentFromElements(
  requestId: string,
  stepKey: ElementStepKey,
  source: 'manual' | 'agent' | 'auto' = 'manual',
  createdById?: string,
): Promise<{ content: string; invalidated: { stepKey: string; title: string; stepOrder: number }[] }> {
  const elements = await listElements(requestId, stepKey);
  // Instantané des éléments (source de vérité) pour une restauration fidèle.
  const elementsJson = JSON.stringify(
    elements.map((el) => ({
      stableId: el.stableId,
      order: el.order,
      data: el.data,
      status: el.status,
      source: el.source,
      previousData: el.previousData,
    })),
  );

  const step = await prisma.workflowStep.findUnique({
    where: { requestId_stepKey: { requestId, stepKey } },
  });

  // « profile » : le contenu reste le document d'étude de marché éditable —
  // il n'est PAS dérivé des fiches avatars (contrairement aux étapes structurées).
  const deriveContent = stepKey !== 'profile';
  const content = deriveContent ? renderElementsMarkdown(stepKey, elements) : step?.content || '';

  let invalidated: { stepKey: string; title: string; stepOrder: number }[] = [];
  if (step) {
    const updated = await prisma.workflowStep.update({
      where: { id: step.id },
      data: {
        ...(deriveContent ? { content } : {}),
        elementsJson,
        ...(step.status === 'PENDING' ? { status: 'GENERATED' } : {}),
      },
    });
    await createStepVersion(requestId, stepKey, updated, source, createdById);
    // Une étape validée dont les éléments changent invalide la suite.
    if (step.status === 'VALIDATED') {
      invalidated = await cascadeInvalidation(requestId, step.stepOrder);
    }
  }

  return { content, invalidated };
}
