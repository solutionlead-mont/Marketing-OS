// Étape 5 « RÉDACTIONS » — AGENT : ARCHITECTE PUBLICITAIRE.
// Framework Pain – Push – Solution (P.P.S.). Couverture avatar + offre + capture,
// créative séparée (hooks / bodies / ctas numérotés), conformité Meta,
// contrôle final en 10 questions, protection des champs modifiés à la main.

import { createHash } from 'node:crypto';
import { buildStepPrompt, callClaude, type PreviousStep } from '@/lib/ai';
import { prisma } from '@/lib/prisma';
import {
  applyRedactionsDefaults,
  cleanElementData,
  listElements,
  renderElementsMarkdown,
  syncStepContentFromElements,
  type ElementData,
  type StructuredElement,
} from '@/lib/elements';
import { loadOfferStudy } from '@/lib/offer-study';
import { toAiContext, type AiRequestContext } from '@/lib/request-context';

export type ControleReponse = 'OUI' | 'NON';

export type RedactionStudyStateData = {
  inputSignature: string;
  pairSignatures: Record<string, string>;
  variantCounters: Record<string, Record<'H' | 'B' | 'C', number>>;
  controleFinal: Record<string, ControleReponse>;
  warning?: string | null;
  updatedAt?: string;
};

export const ANGLES = [
  'Conséquences', 'Frustration quotidienne', 'Erreur fréquente', 'Coût de l’inaction',
  'Idée reçue', 'Mauvaise expérience passée', 'Déclencheur', 'Résultat souhaité',
  'Méthode différenciante', 'Objection', 'Offre', 'Preuve',
] as const;

export const FORMATS = [
  'Image statique', 'Vidéo courte', 'Vidéo explicative', 'Carrousel',
] as const;

export const BOUTONS_META = [
  'En savoir plus', 'Obtenir un devis', 'S’inscrire', 'Réserver', 'Envoyer un message',
] as const;

export const CONTROLE_REDACTIONS_QUESTIONS: string[] = [
  'Une seule douleur, du début à la fin ?',
  'Les angles d’un même avatar sont-ils réellement différents ?',
  'Hook, body et CTA sont-ils séparés et numérotés ?',
  'Chaque hook fonctionne-t-il avec le body et le CTA ?',
  'Les longueurs du format sont-elles respectées ?',
  'Le texte principal suit-il l’ordre P.P.S. ?',
  'La promesse est-elle identique dans l’annonce, l’offre et la capture ?',
  'Le CTA et le bouton correspondent-ils à la capture ?',
  'Preuves, garanties et conditions sont-elles [CONFIRMÉ] ?',
  'Les règles Meta connues sont-elles respectées ?',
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

export type AdPair = {
  key: string;
  avatar: StructuredElement;
  offer: StructuredElement;
  capture: StructuredElement | null;
  concepts: StructuredElement[];
  codeArchitecture: string;
  captureCible: string;
  langue: string;
  messageUtilise: string;
  ton: string;
  signature: string;
  problemes: string[];
};

/** Liste tous les couples avatar + offre + capture, avec leur signature d'entrée. */
export async function listAdPairs(requestId: string): Promise<{ pairs: AdPair[]; signature: string; ton: string }> {
  const [avatars, offers, captures, concepts, offerState] = await Promise.all([
    listElements(requestId, 'profile'),
    listElements(requestId, 'offres'),
    listElements(requestId, 'captures'),
    listElements(requestId, 'concept'),
    loadOfferStudy(requestId),
  ]);
  const ton = offerState.state.ton || 'Vouvoiement';
  const pairs: AdPair[] = [];

  for (const offer of offers) {
    const rawAvatars = offer.data.avatarsCibles;
    const ids = Array.isArray(rawAvatars)
      ? rawAvatars.map(String)
      : String(rawAvatars || '').split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
    const offerAvatars = ids.length
      ? avatars.filter((a) => ids.includes(a.stableId))
      : avatars.filter((a) => a.stableId === offer.data.avatarCible);

    for (const avatar of offerAvatars) {
      const capture = captures.find((c) => String(c.data.offreCible || '') === offer.stableId) || null;
      const captureCible = capture?.stableId || 'CAP-Manquant';
      const conceptsForPair = concepts.filter((co) => String(co.data.avatarCible || '') === avatar.stableId && String(co.data.offreCible || '') === offer.stableId);
      const codeArchitecture = String(capture?.data.codeArchitecture || 'CA-Manquant');
      const key = `${avatar.stableId}|${offer.stableId}|${captureCible}`;
      const langue = String(avatar.data.langue || (String(offer.data.langues || '').includes('Anglais') ? 'Anglais' : 'Français'));
      const messageUtilise = String(offer.data.messageGlobal ? 'MG-001' : (Array.isArray(offer.data.variantes) ? 'VA-001' : 'MG-001'));
      const problemes: string[] = [];
      if (!avatar) problemes.push('avatar manquant');
      if (!offer) problemes.push('offre manquante');
      if (!capture) problemes.push(`capture manquante pour ${offer.stableId} (${String(offer.data.numeroOffre || '')})`);
      const payload = {
        avatar: avatar.data,
        offer: offer.data,
        capture: capture?.data || null,
        concepts: conceptsForPair.map((co) => ({ id: co.stableId, ...co.data })),
        ton,
        langue,
        messageUtilise,
      };
      const signature = createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16);
      pairs.push({ key, avatar, offer, capture, concepts: conceptsForPair, codeArchitecture, captureCible, langue, messageUtilise, ton, signature, problemes });
    }
  }

  const signature = createHash('sha256').update(JSON.stringify(pairs.map((p) => `${p.key}:${p.signature}`))).digest('hex').slice(0, 16);
  return { pairs, signature, ton };
}

export function diffPairs(
  stored: Record<string, string>,
  live: Record<string, string>,
): { added: string[]; modified: string[]; removed: string[] } {
  return {
    added: Object.keys(live).filter((k) => !stored[k]),
    modified: Object.keys(live).filter((k) => stored[k] && stored[k] !== live[k]),
    removed: Object.keys(stored).filter((k) => !live[k]),
  };
}

export async function loadRedactionStudy(requestId: string): Promise<{
  state: RedactionStudyStateData;
  pairs: AdPair[];
  elements: StructuredElement[];
  diff: { added: string[]; modified: string[]; removed: string[] };
  signature: string;
  ton: string;
}> {
  const [{ pairs, signature, ton }, elements] = await Promise.all([
    listAdPairs(requestId),
    listElements(requestId, 'redactions'),
  ]);
  let row = await prisma.redactionStudyState.findUnique({ where: { requestId } });
  if (!row) {
    row = await prisma.redactionStudyState.create({
      data: { requestId, pairSignatures: JSON.stringify({}) },
    });
  }
  const stored = parseJson<Record<string, string>>(row.pairSignatures, {});
  const live = Object.fromEntries(pairs.map((p) => [p.key, p.signature]));
  return {
    state: {
      inputSignature: row.inputSignature,
      pairSignatures: stored,
      variantCounters: parseJson(row.variantCounters, {}),
      controleFinal: parseJson(row.controleJson, {}),
      warning: row.warning,
      updatedAt: row.updatedAt.toISOString(),
    },
    pairs,
    elements,
    diff: diffPairs(stored, live),
    signature,
    ton,
  };
}

export function redactionControleValide(controleFinal: Record<string, string>): boolean {
  return CONTROLE_REDACTIONS_QUESTIONS.every((_, i) => controleFinal[String(i + 1)] === 'OUI');
}

export function redactionControleMessage(controleFinal: Record<string, string>): string {
  const manquantes = CONTROLE_REDACTIONS_QUESTIONS.map((_, i) => String(i + 1))
    .filter((k) => controleFinal[k] !== 'OUI')
    .map((k) => `question ${k} « ${CONTROLE_REDACTIONS_QUESTIONS[Number(k) - 1]} » (réponse : ${controleFinal[k] || 'à répondre'})`);
  return `Validation bloquée : les 10 questions du contrôle final des rédactions doivent répondre OUI. ${manquantes.join(' ; ')}.`;
}

function findVariant(list: unknown, numero: string): { numero: string; texte: string } | null {
  if (!Array.isArray(list)) return null;
  const item = list.find((v) => v && typeof v === 'object' && String((v as Record<string, unknown>).numero) === numero);
  if (!item) return null;
  const o = item as Record<string, unknown>;
  return { numero, texte: String(o.texte || '') };
}

/** Version assemblée de la combinaison active, prête à copier. */
export function assembleAd(data: ElementData): string {
  const combo = String(data.combinaisonActive || 'H1 + B1 + C1');
  const [h, b, c] = combo.split('+').map((s) => s.trim());
  const parts: string[] = [];
  const hook = h ? findVariant(data.hooks, h) : null;
  const body = b ? findVariant(data.bodies, b) : null;
  const cta = c ? findVariant(data.ctas, c) : null;
  if (hook?.texte) parts.push(`HOOK ${hook.numero} : ${hook.texte}`);
  if (body?.texte) parts.push(`BODY ${body.numero} : ${body.texte}`);
  if (cta?.texte) parts.push(`CTA ${cta.numero} : ${cta.texte}`);
  if (data.textePrincipal) parts.push(`TEXTE PRINCIPAL :\n${String(data.textePrincipal)}`);
  const titre = Array.isArray(data.titres)
    ? (data.titres as Record<string, unknown>[]).find((t) => t.recommande === true)?.texte
      || (data.titres as Record<string, unknown>[])[0]?.texte
    : null;
  const description = Array.isArray(data.descriptions)
    ? (data.descriptions as Record<string, unknown>[]).find((d) => d.recommande === true)?.texte
      || (data.descriptions as Record<string, unknown>[])[0]?.texte
    : null;
  if (titre) parts.push(`TITRE : ${String(titre)}`);
  if (description) parts.push(`DESCRIPTION : ${String(description)}`);
  if (data.boutonMeta) parts.push(`BOUTON META : ${String(data.boutonMeta)}`);
  return parts.join('\n\n');
}

export function withAssembledVersion(data: ElementData): ElementData {
  const assembled = assembleAd(data);
  return assembled ? { ...data, versionAssemblee: assembled } : data;
}

export function nextVariantNumber(counters: Record<string, Record<string, number>>, stableId: string, kind: 'H' | 'B' | 'C'): number {
  const current = counters[stableId] || { H: 0, B: 0, C: 0 };
  return (Number(current[kind]) || 0) + 1;
}

export function syncVariantCounters(
  counters: Record<string, Record<string, number>>,
  stableId: string,
  data: ElementData,
): Record<string, Record<string, number>> {
  const maxOf = (list: unknown, kind: string) => (Array.isArray(list) ? list.reduce((m, v) => {
    const s = String(v && typeof v === 'object' ? (v as Record<string, unknown>).numero || '' : '');
    const match = s.match(new RegExp(`^${kind}(\\d+)$`));
    return match ? Math.max(m, parseInt(match[1], 10)) : m;
  }, 0) : 0);
  const prev = counters[stableId] || { H: 0, B: 0, C: 0 };
  return {
    ...counters,
    [stableId]: {
      H: Math.max(Number(prev.H) || 0, maxOf(data.hooks, 'H')),
      B: Math.max(Number(prev.B) || 0, maxOf(data.bodies, 'B')),
      C: Math.max(Number(prev.C) || 0, maxOf(data.ctas, 'C')),
    },
  };
}

/** Tableau de couverture [avatar | offre | capture | nb pubs | angles | formats]. */
export function coverageRows(pairs: AdPair[], elements: StructuredElement[]) {
  const rows = pairs.map((p) => {
    const ads = elements.filter((e) =>
      String(e.data.avatarCible || '') === p.avatar.stableId &&
      String(e.data.offreCible || '') === p.offer.stableId,
    );
    const angles = [...new Set(ads.map((a) => String(a.data.angle || '')).filter(Boolean))];
    const formats = [...new Set(ads.map((a) => String(a.data.format || '')).filter(Boolean))];
    return {
      key: p.key,
      avatar: p.avatar.stableId,
      offre: `${p.offer.stableId} · ${String(p.offer.data.numeroOffre || '')}`,
      capture: `${p.captureCible} · ${p.codeArchitecture}`,
      nbPublicites: ads.length,
      angles,
      formats,
      manque: p.problemes.length ? p.problemes.join(' ; ') : ads.length < 2 ? 'Moins de 2 publicités' : null,
    };
  });
  return rows;
}

export function renderRedactionsDocument(state: RedactionStudyStateData, elements: StructuredElement[]): string {
  const lines: string[] = [
    '# Rédactions — Architecte publicitaire',
    '',
    `Date de consultation : ${todayIso()} · Framework Pain – Push – Solution (P.P.S.)`,
    '',
    'RÔLE : copywriter spécialisé en Facebook Ads et génération de leads pour entreprises de services. ' +
    'Pour chaque couple avatar + offre : 2 publicités minimum, 2 angles réellement différents, 1 seul problème central commun.',
    '',
    '## Règles de conformité Meta',
    '- Priorité : conformité Meta, puis vérité de l’offre, puis mots exacts de l’avatar.',
    '- Parle de la situation, jamais d’une caractéristique personnelle sensible du lecteur ; rien de culpabilisant ni d’humiliant.',
    '- Aucun résultat garanti, témoignage, preuve, prix, urgence ou rareté inventés. Info manquante : [À COMPLÉTER].',
    '- Aucune publication sans validation humaine.',
  ];

  if (state.warning) lines.push('', `> ⚠️ ${state.warning}`);

  lines.push('', '## Contrôle final (10 questions : OUI / NON)');
  CONTROLE_REDACTIONS_QUESTIONS.forEach((q, i) => {
    const key = String(i + 1);
    lines.push(`${key}. ${state.controleFinal[key] || 'À RÉPONDRE'} — ${q}`);
  });
  if (!redactionControleValide(state.controleFinal)) {
    lines.push('', '> **Statut « Validée » bloqué** : corrigez chaque NON ; toutes les questions doivent répondre OUI.');
  }

  // Livrable 1 : tableau de couverture par couple avatar | offre | capture.
  const groups = new Map<string, { avatar: string; offre: string; capture: string; ads: StructuredElement[] }>();
  for (const el of elements) {
    const avatar = String(el.data.avatarCible || '[À COMPLÉTER]');
    const offre = `${String(el.data.offreCible || '[À COMPLÉTER]')} · ${String(el.data.numeroOffre || '')}`;
    const capture = `${String(el.data.captureCible || '[À COMPLÉTER]')} · ${String(el.data.codeArchitecture || '')}`;
    const key = `${avatar}|${offre}|${capture}`;
    const g = groups.get(key) || { avatar, offre, capture, ads: [] };
    g.ads.push(el);
    groups.set(key, g);
  }
  lines.push('', '## 1. Tableau de couverture', '', '| Avatar | Offre | Capture | Nombre de publicités | Angles | Formats |', '|---|---|---|---|---|---|');
  for (const g of groups.values()) {
    const angles = [...new Set(g.ads.map((a) => String(a.data.angle || '')))].filter(Boolean);
    const formats = [...new Set(g.ads.map((a) => String(a.data.format || '')))].filter(Boolean);
    lines.push(`| ${g.avatar} | ${g.offre} | ${g.capture} | ${g.ads.length} | ${angles.join(', ') || '—'} | ${formats.join(', ') || '—'} |`);
  }

  // Livrable 4 : 1 ou 2 publicités à lancer en premier par campagne + pourquoi.
  const recos = [...new Set(elements.map((e) => String(e.data.recommandationLancement || '')).filter(Boolean))];
  if (recos.length) {
    lines.push('', '## 4. Publicités à lancer en premier (1 ou 2 par campagne + pourquoi)');
    for (const r of recos) lines.push(`- ${r}`);
  }

  const sorted = [...elements].sort((a, b) => {
    const ai = ANGLES.indexOf(a.data.angle as typeof ANGLES[number]);
    const bi = ANGLES.indexOf(b.data.angle as typeof ANGLES[number]);
    const af = FORMATS.indexOf(a.data.format as typeof FORMATS[number]);
    const bf = FORMATS.indexOf(b.data.format as typeof FORMATS[number]);
    return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi) || (af < 0 ? 99 : af) - (bf < 0 ? 99 : bf);
  });

  const toComplete = sorted.flatMap((el) =>
    (Array.isArray(el.data.aCompleter) ? el.data.aCompleter : []).map(String),
  );

  return `${lines.join('\n').trim()}

## Fiches publicités (triées par angle, puis par format)

${renderElementsMarkdown('redactions', sorted).replace(/^# Rédactions\s*/, '')}
${toComplete.length ? `\n## Liste des [À COMPLÉTER]\n${[...new Set(toComplete)].map((s) => `- ${s}`).join('\n')}` : ''}
`.trim();
}

function extractObject(raw: string): Record<string, unknown> | null {
  const stripped = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const tryParse = (s: string): Record<string, unknown> | null => {
    try {
      const json = JSON.parse(s);
      const obj = Array.isArray(json) ? json[0] : json?.element || json?.elements?.[0] || json;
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

/**
 * Contexte ciblé du couple (champs prioritaires du protocole : avatar 5, 6/13/15/18,
 * 10, 19–22, 25, 26–28 ; promesse, bénéfices, garanties, bonus, preuves et capture
 * dans la langue de l'avatar). Évite de transmettre ~180 000 caractères de documents
 * complets par appel Claude (temps de génération et risque de dépassement réseau).
 */
function compactAdContext(pair: AdPair): string {
  const a = pair.avatar.data;
  const o = pair.offer.data;
  const c = pair.capture?.data || {};
  const lang = pair.langue;
  const offerTexts = (o.textesParLangue && typeof o.textesParLangue === 'object' && !Array.isArray(o.textesParLangue))
    ? ((o.textesParLangue as Record<string, unknown>)[lang] || Object.values(o.textesParLangue as Record<string, unknown>)[0])
    : null;
  const capTexts = (c.contenuParLangue && typeof c.contenuParLangue === 'object' && !Array.isArray(c.contenuParLangue))
    ? ((c.contenuParLangue as Record<string, unknown>)[lang] || Object.values(c.contenuParLangue as Record<string, unknown>)[0])
    : null;
  const msgGlobal = (o.messageGlobalParLangue && typeof o.messageGlobalParLangue === 'object' && !Array.isArray(o.messageGlobalParLangue))
    ? ((o.messageGlobalParLangue as Record<string, unknown>)[lang] || Object.values(o.messageGlobalParLangue as Record<string, unknown>)[0])
    : null;
  const variantes = Array.isArray(o.variantes)
    ? (o.variantes as Record<string, unknown>[]).filter((v) => String(v.langue || lang) === lang).slice(0, 2)
    : [];

  const pick = (obj: Record<string, unknown>, keys: string[]) => Object.fromEntries(
    keys.filter((k) => obj[k] !== undefined && obj[k] !== null && obj[k] !== '').map((k) => [k, obj[k]]),
  );
  return JSON.stringify({
    avatar: pick(a, [
      'langue', 'probleme', 'problemeFormule', 'solution', 'description', 'contraintes', 'conscience',
      'passageConscience', 'situationDesiree', 'sentiment', 'croyance', 'realite', 'prejuges',
      'hesitationDelai', 'hesitationResultat', 'hesitationBudget', 'hesitationEfforts',
      'typeProspect', 'zonesConcernees', 'evenementDeclencheur', 'motsCles', 'preuvesUtilisees',
      'niveauConfiance', 'aVerifier',
    ]),
    offre: {
      ...pick(o, [
        'numeroOffre', 'avatarsCibles', 'benefices', 'garanties', 'leadMagnets', 'preuves',
        'mecanismeAttraction', 'conditionActivation', 'prochaineEtape', 'pubsCitees',
        'avertissementConfiance',
      ]),
      textesDuMessage: offerTexts,
      messageGlobal: msgGlobal,
      variantes,
    },
    capture: {
      ...pick(c, ['codeArchitecture', 'type', 'justification', 'questionsFormulaire', 'coordonnees', 'aConfirmer']),
      contenus: capTexts,
    },
  }, null, 1);
}

function compactPrevious(): PreviousStep[] {
  return [{
    title: 'Offres et captures validées',
    content: "Les champs prioritaires des fiches AV, OF et CA sont fournis dans le bloc COUPLE ci-dessous (source de vérité). Les concepts (étape Concept) sont fournis quand disponibles : respecte-les strictement (niveau de conscience, famille, place du service, structure du texte, action CTA). N'écris aucun hook avant que ces champs soient définis.",
  }];
}

function buildAdPrompt(
  request: AiRequestContext,
  pair: AdPair,
  count: number,
  excludedCombos: string[],
  singleAngle?: string,
  forcedFormat?: string,
): string {
  const offer = pair.offer.data;
  const langues = String(offer.langues || pair.langue);
  const consigneVolume = singleAngle
    ? `Rédige UNE seule publicité supplémentaire (numeroPublicite à laisser vide, l'ID sera attribué par le serveur) avec un angle RÉELLEMENT DIFFÉRENT de ceux déjà utilisés (${excludedCombos.join(' ; ') || 'aucun'}) et le format ${forcedFormat || 'Image statique'}.`
    : `Rédige EXACTEMENT ${count} publicité(s) pour ce couple, avec ${count >= 2 ? 'des angles réellement différents' : 'un angle pertinent'} mais UN SEUL problème central commun. Justifie le volume choisi dans volumeJustification.`;

  return `${buildStepPrompt('redactions', request, compactPrevious())}

COUPLE AVATAR + OFFRE + CAPTURE (source de vérité — ne RIEN inventer au-delà) :
avatar = ${pair.avatar.stableId} · langue = ${pair.langue} · offre = ${pair.offer.stableId} (${String(offer.numeroOffre || '')}) · capture = ${pair.captureCible} (${pair.codeArchitecture}) · ton = ${pair.ton} · message = ${pair.messageUtilise}
${compactAdContext(pair)}
Angles / formats déjà utilisés sur ce couple : ${excludedCombos.join(' ; ') || 'aucun'}.

${consigneVolume}
${singleAngle ? `Angle imposé : ${singleAngle}.` : ''}
N'UTILISE PAS les angles déjà présents. Format : image statique par défaut ; vidéo seulement si production possible ; carrousel pour étapes, preuves ou cas. N'invente ni promesse, prix, garantie, preuve, témoignage, urgence ou rareté. Marque [À COMPLÉTER] ce qui manque.

Réponds UNIQUEMENT avec un objet JSON valide {"elements":[{...}, ...],"volumeJustification":"...","recommandationLancement":"...","aCompleter":["..."],"controleFinal":["1. OUI|NON — Une seule douleur ?", ... 10 entrées]}.
Chaque élément de "elements" contient EXACTEMENT ces champs :
numeroOffre ("${String(offer.numeroOffre || '')}"), offreCible ("${pair.offer.stableId}"), codeArchitecture ("${pair.codeArchitecture}"), captureCible ("${pair.captureCible}"), avatarCible ("${pair.avatar.stableId}"), messageUtilise ("${pair.messageUtilise}"), langue ("${pair.langue}"), problemeCentral, angle (parmi les 12), format (parmi les 4), formatRaison,
hooks (tableau de 4 objets {numero:"H1".."H4", texte, difference}), bodies (tableau de 1 objet {numero:"B1", texte, difference}), ctas (tableau de 1 objet {numero:"C1", texte, difference}), combinaisonActive ("H1 + B1 + C1"), ideeVisuelle, textePrincipal,
titres (3 objets {texte, recommande: booléen dont 1 seul true}), descriptions (3 objets {texte, recommande: booléen dont 1 seul true}), boutonMeta (parmi ${BOUTONS_META.join(' | ')}, défaut "En savoir plus"), priorite ("À lancer" ou "Réserve"), statutPublicite ("À valider"), originePhrases (tableau de chaînes),
voixTexteEcranPlan (pour une vidéo : tableau d'objets {element, voix, texteEcran, plan}), aCompleter (tableau), controleFinal (10 chaînes « N. OUI|NON — <question> »).
Langue(s) de l'offre : ${langues} — rédige dans LA LANGUE de l'avatar (${pair.langue}), formulations naturelles.
Rappel des longueurs : Image statique → hook ≤6 mots et ≤50 caractères, body 1 ligne ≤10 mots, CTA 2–4 mots ; Vidéo courte → hook 1–2 phrases (3 premières secondes), body 1–2 phrases, CTA 1 phrase ; Vidéo explicative → hook 1–2 phrases, body 3–6 phrases, CTA 1 phrase ; Carrousel → hook carte 1, body 1–3 cartes une idée chacune, CTA dernière carte.
Aucun texte hors JSON.`;
}

/**
 * Lit une réponse contenant PLUSIEURS publicités et conserve l'enveloppe
 * { elements: [...], volumeJustification, ... }. Ne pas utiliser extractObject ici :
 * il ne renvoie que la première publicité, sans le tableau « elements ».
 */
function extractBatch(raw: string): Record<string, unknown> | null {
  const stripped = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const candidates = [stripped];
  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start >= 0 && end > start) candidates.push(stripped.slice(start, end + 1));
  for (const candidate of candidates) {
    try {
      const json = JSON.parse(candidate);
      if (Array.isArray(json)) return { elements: json };
      if (json && Array.isArray(json.elements)) return json as Record<string, unknown>;
    } catch {
      // Texte autour du JSON : on essaie le candidat suivant.
    }
  }
  return null;
}

type GeneratedBatch = {
  elements: ElementData[];
  volumeJustification: string;
  recommandationLancement: string;
  aCompleter: string[];
  controleFinal: string[];
};

/** Normalise la réponse IA pour garantir les invariants du protocole (4 H / 1 B / 1 C, etc.). */
function normalizeAdElement(raw: ElementData, pair: AdPair): ElementData {
  const normalizeList = (list: unknown, prefix: string, fallbackCount: number): Record<string, unknown>[] => {
    const arr = Array.isArray(list) ? list : [];
    const out = arr.filter((v): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v))
      .map((v, i) => ({
        numero: `${prefix}${i + 1}`,
        texte: String(v.texte || v.text || '').trim(),
        difference: String(v.difference || '').trim(),
      }))
      .filter((v) => v.texte);
    while (out.length < fallbackCount) out.push({ numero: `${prefix}${out.length + 1}`, texte: '', difference: '' });
    return out.slice(0, Math.max(out.length, fallbackCount));
  };
  const choices = (list: unknown): Record<string, unknown>[] => {
    const arr = (Array.isArray(list) ? list : []).filter((v): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v))
      .map((v) => ({ texte: String(v.texte || v.text || '').trim(), recommande: v.recommande === true }))
      .filter((v) => v.texte);
    if (arr.length && !arr.some((v) => v.recommande)) arr[0].recommande = true;
    return arr.slice(0, 3);
  };
  const hooks = normalizeList(raw.hooks, 'H', 4);
  const bodies = normalizeList(raw.bodies, 'B', 1);
  const ctas = normalizeList(raw.ctas, 'C', 1);
  return {
    ...raw,
    numeroOffre: String(raw.numeroOffre || pair.offer.data.numeroOffre || ''),
    offreCible: pair.offer.stableId,
    codeArchitecture: pair.codeArchitecture,
    captureCible: pair.captureCible,
    avatarCible: pair.avatar.stableId,
    messageUtilise: String(raw.messageUtilise || pair.messageUtilise),
    langue: pair.langue,
    hooks,
    bodies,
    ctas,
    combinaisonActive: String(raw.combinaisonActive || 'H1 + B1 + C1'),
    titres: choices(raw.titres),
    descriptions: choices(raw.descriptions),
    boutonMeta: String(raw.boutonMeta || 'En savoir plus'),
    priorite: String(raw.priorite || 'À lancer'),
    statutPublicite: 'À valider',
    originePhrases: Array.isArray(raw.originePhrases) ? raw.originePhrases.map(String) : ['champ de l’avatar'],
    controleFinal: Array.isArray(raw.controleFinal) ? raw.controleFinal.map(String).slice(0, 10) : [],
  };
}

async function generateBatch(
  request: AiRequestContext,
  pair: AdPair,
  count: number,
  excludedCombos: string[],
  singleAngle?: string,
  forcedFormat?: string,
): Promise<{ batch: GeneratedBatch | null; apiError?: string }> {
  if (!process.env.CLAUDE_API_KEY) {
    return { batch: null, apiError: 'CLAUDE_API_KEY absente : publicités non générées.' };
  }
  const prompt = buildAdPrompt(request, pair, count, excludedCombos, singleAngle, forcedFormat);
  let parsed: Record<string, unknown> | null = null;
  let apiError: string | undefined;
  try {
    parsed = extractBatch(await callClaude(prompt, 16000));
    if (!parsed || !Array.isArray(parsed.elements)) {
      parsed = extractBatch(await callClaude(
        `${prompt}\n\nIMPORTANT : ta réponse précédente n'était pas un JSON valide. Réponds EXACTEMENT avec {"elements":[...],"volumeJustification":"...","recommandationLancement":"...","aCompleter":[],"controleFinal":[]}.`,
        16000,
      ));
    }
    if (!parsed || !Array.isArray(parsed.elements)) apiError = `Réponse IA non exploitable pour ${pair.key}.`;
  } catch (error: any) {
    apiError = `Génération impossible pour ${pair.key} (${clip(error?.message || 'erreur IA', 120)}).`;
  }
  if (!parsed || !Array.isArray(parsed.elements)) return { batch: null, apiError };
  const rawElements = parsed.elements as unknown[];
  const batchControle = Array.isArray(parsed.controleFinal) ? parsed.controleFinal.map(String).slice(0, 10) : [];
  return {
    batch: {
      elements: rawElements
        .filter((e): e is ElementData => !!e && typeof e === 'object' && !Array.isArray(e))
        .map((e) => normalizeAdElement({ ...e, controleFinal: (e as Record<string, unknown>).controleFinal || batchControle }, pair)),
      volumeJustification: String(parsed.volumeJustification || ''),
      recommandationLancement: String(parsed.recommandationLancement || ''),
      aCompleter: Array.isArray(parsed.aCompleter) ? parsed.aCompleter.map(String) : [],
      controleFinal: Array.isArray(parsed.controleFinal) ? parsed.controleFinal.map(String) : [],
    },
    apiError,
  };
}

/** Crée les publicités en base sans jamais toucher aux existantes. */
export async function persistGeneratedAds(
  requestId: string,
  ads: ElementData[],
  extra: Partial<ElementData> = {},
): Promise<StructuredElement[]> {
  const existing = await prisma.workflowElement.findMany({
    where: { requestId, stepKey: 'redactions' },
    orderBy: { order: 'asc' },
  });
  const used = existing.map((e) => e.stableId);
  let n = 1;
  const toCreate = ads.map((ad, i) => {
    while (used.includes(`AD-${String(n).padStart(2, '0')}`)) n++;
    const stableId = `AD-${String(n).padStart(2, '0')}`;
    used.push(stableId);
    const cleaned = cleanElementData('redactions', ad);
    const data = withAssembledVersion(applyRedactionsDefaults(stableId, { ...cleaned, ...extra, numeroPublicite: `RE-${String(n).padStart(3, '0')}` }));
    return {
      requestId,
      stepKey: 'redactions',
      stableId,
      order: existing.length + i,
      data: JSON.stringify(data),
      status: 'A_VALIDER',
      source: 'agent',
    };
  });
  if (toCreate.length) await prisma.workflowElement.createMany({ data: toCreate });
  const all = await listElements(requestId, 'redactions');
  const createdIds = new Set(toCreate.map((c) => c.stableId));
  // Retourne les éléments créés en tête pour que l'appelant puisse les identifier.
  return [...all.filter((e) => createdIds.has(e.stableId)), ...all.filter((e) => !createdIds.has(e.stableId))];
}

/** Met à jour l'état d'étude (signatures, contrôle final, compteurs H/B/C) + version du document. */
export async function saveRedactionStudy(
  requestId: string,
  patch: {
    inputSignature?: string;
    pairSignatures?: Record<string, string>;
    variantCounters?: Record<string, Record<'H' | 'B' | 'C', number>>;
    controleFinal?: Record<string, ControleReponse>;
    warning?: string | null;
  },
  createdById?: string,
  source: 'manual' | 'agent' = 'manual',
): Promise<{
  state: RedactionStudyStateData;
  content: string;
  invalidated: { stepKey: string; title: string; stepOrder: number }[];
}> {
  let row = await prisma.redactionStudyState.findUnique({ where: { requestId } });
  if (!row) row = await prisma.redactionStudyState.create({ data: { requestId } });
  const updated = await prisma.redactionStudyState.update({
    where: { id: row.id },
    data: {
      ...(patch.inputSignature !== undefined ? { inputSignature: patch.inputSignature } : {}),
      ...(patch.pairSignatures !== undefined ? { pairSignatures: JSON.stringify(patch.pairSignatures) } : {}),
      ...(patch.variantCounters !== undefined ? { variantCounters: JSON.stringify(patch.variantCounters) } : {}),
      ...(patch.controleFinal !== undefined ? { controleJson: JSON.stringify(patch.controleFinal) } : {}),
      ...(patch.warning !== undefined ? { warning: patch.warning } : {}),
    },
  });
  const state: RedactionStudyStateData = {
    inputSignature: updated.inputSignature,
    pairSignatures: parseJson(updated.pairSignatures, {}),
    variantCounters: parseJson(updated.variantCounters, {}),
    controleFinal: parseJson(updated.controleJson, {}),
    warning: updated.warning,
    updatedAt: updated.updatedAt.toISOString(),
  };
  const elements = await listElements(requestId, 'redactions');
  const content = renderRedactionsDocument(state, elements);
  const synced = await syncStepContentFromElements(requestId, 'redactions', source, createdById, {
    content,
    studyJson: JSON.stringify(state),
  });
  return { state, content, invalidated: synced.invalidated };
}

/**
 * Déclenchement :
 * - initial : première ouverture génère les publicités manquantes pour tous les couples valides ;
 *   ouvertures suivantes → charge sans rien générer et signale « Nouvelles données disponibles ».
 * - generate-missing : action utilisateur → génère uniquement les couples sans publicité.
 * - generate-more : ajoute une publicité sur un angle/format différent pour un couple.
 * - regenerate : régénère une publicité en conservant les champs modifiés à la main.
 */
export async function runRedactionsGeneration(
  requestId: string,
  createdById: string,
  action: 'initial' | 'generate-missing' | 'generate-more' | 'regenerate' = 'initial',
  body: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const { state, pairs, elements, diff, signature } = await loadRedactionStudy(requestId);
  const request = await prisma.request.findUnique({ where: { id: requestId }, include: { services: { orderBy: { order: 'asc' } } } });
  if (!request) throw new Error('Demande introuvable');
  const aiRequest = toAiContext(request);
  const liveSignatures = Object.fromEntries(pairs.map((p) => [p.key, p.signature]));

  if (action === 'regenerate') {
    const stableId = String(body.stableId || '');
    const target = elements.find((e) => e.stableId === stableId);
    const pair = pairs.find((p) =>
      p.avatar.stableId === String(target?.data.avatarCible || '') &&
      p.offer.stableId === String(target?.data.offreCible || ''),
    );
    if (!target || !pair || !pair.capture) return { skipped: true, reason: 'Publicité, avatar, offre ou capture introuvable', state };
    const existingCombos = elements
      .filter((e) => e.data.avatarCible === pair.avatar.stableId && e.data.offreCible === pair.offer.stableId && e.stableId !== stableId)
      .map((e) => `${e.data.angle} / ${e.data.format}`);
    const { batch, apiError } = await generateBatch(aiRequest, pair, 1, existingCombos, String(target.data.angle || undefined));
    if (!batch?.elements.length) return { skipped: true, apiError, state };
    const generated = normalizeAdElement(cleanElementData('redactions', batch.elements[0]), pair);
    const modified = (target.humanModified || {}) as Record<string, true>;
    let protectedCount = 0;
    const proposed: Record<string, unknown> = {};
    const nextData: ElementData = { ...generated };
    for (const k of Object.keys(modified).filter((k) => modified[k])) {
      if (target.data[k] !== undefined) {
        nextData[k] = target.data[k];
        if (JSON.stringify(generated[k]) !== JSON.stringify(target.data[k])) proposed[k] = generated[k];
        protectedCount++;
      }
    }
    const finalData = withAssembledVersion(applyRedactionsDefaults(target.stableId, nextData));
    const updated = await prisma.workflowElement.update({
      where: { id: target.id },
      data: {
        data: JSON.stringify(finalData),
        previousData: JSON.stringify(target.data),
        proposedData: Object.keys(proposed).length ? JSON.stringify(proposed) : null,
        humanModified: JSON.stringify(modified),
        status: 'A_VALIDER',
        source: 'agent',
      },
    });
    const counters = syncVariantCounters(state.variantCounters, target.stableId, finalData);
    const saved = await saveRedactionStudy(requestId, {
      variantCounters: counters,
      warning: protectedCount ? `${protectedCount} champ(s) modifié(s) à la main conservé(s).` : state.warning || null,
    }, createdById, 'agent');
    return { skipped: false, regenerated: updated.stableId, protectedCount, apiError, state: saved.state, invalidated: saved.invalidated };
  }

  const hasNewData = diff.added.length > 0 || diff.modified.length > 0 || diff.removed.length > 0;
  const firstOpen = !Object.keys(state.pairSignatures).length && !elements.length;

  // Ouvertures suivantes : on charge sans rien générer ; l'utilisateur décide.
  if (action === 'initial' && !firstOpen) {
    const warning = hasNewData
      ? `Nouvelles données disponibles : ${[...diff.added, ...diff.modified, ...diff.removed].join(', ')}. Générez uniquement les publicités manquantes ou ignorez l’avertissement.`
      : state.warning || null;
    const next = warning !== state.warning ? (await saveRedactionStudy(requestId, { warning }, createdById)).state : state;
    return { skipped: true, hasNewData, diff, state: next, warning: next.warning, controlBlocked: !redactionControleValide(next.controleFinal) };
  }

  const covered = new Set(elements.map((e) => `${e.data.avatarCible}|${e.data.offreCible}`).filter((s) => s !== '|'));
  // Un couple déjà généré et dont toutes les publicités ont été supprimées n'est
  // pas recréé seul (« ne pas recréer seul une publicité supprimée »).
  const missingPairs = pairs.filter((p) =>
    !p.problemes.length &&
    !covered.has(`${p.avatar.stableId}|${p.offer.stableId}`) &&
    (action === 'initial' ? firstOpen : !state.pairSignatures[p.key]),
  );
  const blockedPairs = pairs.filter((p) => p.problemes.length);

  if (!missingPairs.length) {
    const warning = [
      ...blockedPairs.map((p) => `${p.key} : ${p.problemes.join(', ')} — aucune publicité générée.`),
      ...(hasNewData ? ['Nouvelles données disponibles : aucune publicité manquante à créer.'] : []),
    ].join(' ') || state.warning || null;
    const nextSignatures = action === 'generate-missing' ? { ...state.pairSignatures, ...liveSignatures } : state.pairSignatures;
    const next = warning !== state.warning || action === 'generate-missing'
      ? (await saveRedactionStudy(requestId, { pairSignatures: nextSignatures, warning }, createdById)).state
      : state;
    return { skipped: true, createdCount: 0, hasNewData: action === 'initial' ? hasNewData : false, diff, state: next, warning: next.warning };
  }

  const created: ElementData[] = [];
  const succeededPairs = new Set<string>();
  const errors: string[] = [];
  let volumeJustification = '';
  let recommandationLancement = '';
  let aCompleter: string[] = [];

  // Jusqu'à 2 couples en parallèle : divise le temps total par ~2 sans saturer l'API.
  const queue = [...missingPairs];
  const worker = async () => {
    while (queue.length) {
      const pair = queue.shift();
      if (!pair) break;
      const existingCombos = elements
        .filter((e) => e.data.avatarCible === pair.avatar.stableId && e.data.offreCible === pair.offer.stableId)
        .map((e) => `${e.data.angle} / ${e.data.format}`);
      const { batch, apiError } = await generateBatch(aiRequest, pair, 2, existingCombos);
      if (apiError) errors.push(apiError);
      if (!batch?.elements.length) continue;
      succeededPairs.add(pair.key);
      // Protocole : 1 seul problème central commun pour le couple.
      const central = String(
        batch.elements.find((e) => String(e.problemeCentral || '').trim())?.problemeCentral ||
        pair.avatar.data.probleme ||
        pair.avatar.data.problemeFormule ||
        '',
      ).trim();
      const normalized = batch.elements.map((e) => ({ ...e, problemeCentral: central || String(e.problemeCentral || '').trim() }));
      created.push(...normalized);
      if (batch.volumeJustification) volumeJustification += `${pair.key} : ${batch.volumeJustification} `;
      if (batch.recommandationLancement) recommandationLancement += `${pair.key} : ${batch.recommandationLancement} `;
      aCompleter = [...aCompleter, ...batch.aCompleter];
    }
  };
  await Promise.all([worker(), worker()]);

  const savedElements = await persistGeneratedAds(requestId, created, {
    volumeJustification: volumeJustification.trim(),
    recommandationLancement: recommandationLancement.trim(),
    aCompleter,
  });

  let counters = state.variantCounters;
  for (const el of savedElements) counters = syncVariantCounters(counters, el.stableId, el.data);

  const nextSignatures = { ...state.pairSignatures };
  for (const pair of missingPairs) {
    if (succeededPairs.has(pair.key)) nextSignatures[pair.key] = liveSignatures[pair.key];
  }
  const sensitive = /(sant[ée]|m[ée]dical|finance|financier|cr[ée]dit|endett|emploi|recrut|logement|immobilier|juridique|legal|debt|health|housing)/i.test(
    `${request.services.map((s) => `${s.activity} ${s.description} ${s.extraContext || ''}`).join(' ')} ${request.extraContext || ''}`,
  );
  const warnings = [
    ...errors,
    ...blockedPairs.map((p) => `${p.key} : ${p.problemes.join(', ')} — aucune publicité générée.`),
    ...(sensitive ? ['Secteur sensible (santé / finance / emploi / logement / juridique) : vérifier les règles publicitaires locales avant toute publication.'] : []),
    ...(created.length ? [] : ['Aucune publicité générée : complétez les espaces manuellement.']),
  ];
  const saved = await saveRedactionStudy(requestId, {
    inputSignature: signature,
    pairSignatures: nextSignatures,
    variantCounters: counters,
    warning: warnings.join(' · ') || null,
  }, createdById, 'agent');
  return {
    skipped: false,
    createdCount: created.length,
    hasNewData: false,
    diff,
    warning: saved.state.warning,
    apiError: errors.join(' · ') || undefined,
    state: saved.state,
    invalidated: saved.invalidated,
    controlBlocked: !redactionControleValide(saved.state.controleFinal),
  };
}

/** Ajoute UNE publicité supplémentaire sur un couple (angle/format différents). */
export async function generateAdditionalAd(
  requestId: string,
  createdById: string,
  pairKey: string,
): Promise<Record<string, unknown>> {
  const { state, pairs, elements } = await loadRedactionStudy(requestId);
  const pair = pairs.find((p) => p.key === pairKey);
  if (!pair || pair.problemes.length) return { error: 'Couple avatar + offre + capture invalide ou incomplet' };
  const request = await prisma.request.findUnique({ where: { id: requestId }, include: { services: { orderBy: { order: 'asc' } } } });
  if (!request) throw new Error('Demande introuvable');
  const existing = elements.filter((e) =>
    e.data.avatarCible === pair.avatar.stableId && e.data.offreCible === pair.offer.stableId,
  );
  const existingCombos = existing.map((e) => `${e.data.angle} / ${e.data.format}`);
  const usedAngles = new Set(existing.map((e) => String(e.data.angle || '')));
  const chosenAngle = ANGLES.find((a) => !usedAngles.has(a)) || 'Offre';
  // Image statique par défaut ; carrousel seulement pour étapes/preuves/cas.
  const chosenFormat = ['Preuve', 'Méthode différenciante'].includes(chosenAngle) ? 'Carrousel' : 'Image statique';
  const { batch, apiError } = await generateBatch(toAiContext(request), pair, 1, existingCombos, chosenAngle, chosenFormat);
  if (!batch?.elements.length) return { error: apiError || 'Aucune publicité supplémentaire générée' };
  const savedList = await persistGeneratedAds(requestId, [batch.elements[0]], {
    format: chosenFormat,
    volumeJustification: batch.volumeJustification,
    aCompleter: batch.aCompleter,
  });
  const el = savedList.find((e) => !existing.some((x) => x.id === e.id || x.stableId === e.stableId)) || savedList[0] || null;
  let counters = state.variantCounters;
  if (el) counters = syncVariantCounters(counters, el.stableId, el.data);
  const saved = await saveRedactionStudy(requestId, { variantCounters: counters }, createdById, 'agent');
  return { created: el, state: saved.state, invalidated: saved.invalidated };
}

/** Génère UN nouveau hook / body / CTA compatible, avec le numéro suivant. */
export async function addVariant(
  requestId: string,
  createdById: string,
  elementId: string,
  kind: 'hook' | 'body' | 'cta',
): Promise<Record<string, unknown>> {
  const { state, pairs, elements } = await loadRedactionStudy(requestId);
  const target = elements.find((e) => e.id === elementId);
  if (!target) return { error: 'Publicité introuvable' };
  const key = kind === 'hook' ? 'hooks' : kind === 'body' ? 'bodies' : 'ctas';
  const prefix = kind === 'hook' ? 'H' : kind === 'body' ? 'B' : 'C';
  const pair = pairs.find((p) =>
    p.avatar.stableId === String(target.data.avatarCible || '') &&
    p.offer.stableId === String(target.data.offreCible || ''),
  );
  if (!pair) return { error: 'Couple avatar + offre introuvable pour cette publicité' };
  const request = await prisma.request.findUnique({ where: { id: requestId }, include: { services: { orderBy: { order: 'asc' } } } });
  if (!request) throw new Error('Demande introuvable');
  const number = nextVariantNumber(state.variantCounters, target.stableId, prefix);
  const numero = `${prefix}${number}`;
  const prompt = `${buildStepPrompt('redactions', toAiContext(request), compactPrevious())}

PUBLICITÉ EXISTANTE (source de vérité — ne RIEN changer d'autre) :
${JSON.stringify(target.data, null, 2)}

TÂCHE : crée UN SEUL nouveau ${kind === 'hook' ? 'HOOK' : kind === 'body' ? 'BODY' : 'CTA'} numéroté ${numero}, compatible avec le body et le CTA actifs (ou tous les hooks existants pour un body), la combinaison active ${target.data.combinaisonActive}, la capture ${target.data.captureCible}, le même problème central, le même angle, la même promesse et la même langue (${target.data.langue}).
Propose une idée réellement différente des versions existantes. Respecte strictement les longueurs du format ${target.data.format}.
${kind === 'hook' ? 'Le hook attire l’attention, nomme la douleur ou la situation, ne révèle PAS la solution.' : kind === 'body' ? 'Le body développe la MÊME douleur, montre une conséquence, prépare la solution, et fonctionne avec TOUS les hooks (ne commence pas par « c’est pourquoi », « cela » ou une réponse à un hook précis).' : 'Le CTA dit UNE seule action possible sur la capture liée (2 à 4 mots pour une image statique).'}
Réponds UNIQUEMENT avec un objet JSON valide : {"numero":"${numero}","texte":"...","difference":"<une phrase>"}. Aucun texte hors JSON.`;

  if (!process.env.CLAUDE_API_KEY) return { error: 'CLAUDE_API_KEY absente' };
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = extractObject(await callClaude(prompt, 1200));
  } catch (error: any) {
    return { error: `Création de ${numero} impossible (${clip(error?.message || 'erreur IA', 120)})` };
  }
  if (!parsed || !String(parsed.texte || '').trim()) return { error: `Réponse IA illisible pour ${numero}` };
  const variant = {
    numero,
    texte: String(parsed.texte).trim(),
    difference: String(parsed.difference || '').trim(),
  };
  const list = Array.isArray(target.data[key]) ? [...(target.data[key] as Record<string, unknown>[])] : [];
  const nextData = withAssembledVersion({
    ...target.data,
    [key]: [...list, variant],
  });
  const counters = syncVariantCounters(state.variantCounters, target.stableId, nextData);
  const updated = await prisma.workflowElement.update({
    where: { id: target.id },
    data: {
      data: JSON.stringify(nextData),
      previousData: JSON.stringify(target.data),
      status: 'VALIDATED',
      source: 'human',
    },
  });
  const saved = await saveRedactionStudy(requestId, { variantCounters: counters }, createdById, 'manual');
  return { variant, element: { ...target, data: nextData, status: updated.status, source: updated.source }, state: saved.state, invalidated: saved.invalidated };
}

/** Supprime un hook/body/CTA : conserve au moins un élément, ne réutilise jamais un numéro. */
export async function deleteVariant(
  requestId: string,
  createdById: string,
  elementId: string,
  kind: 'hook' | 'body' | 'cta',
  numero: string,
  replacement?: string,
): Promise<Record<string, unknown>> {
  const { elements } = await loadRedactionStudy(requestId);
  const target = elements.find((e) => e.id === elementId);
  if (!target) return { error: 'Publicité introuvable' };
  const key = kind === 'hook' ? 'hooks' : kind === 'body' ? 'bodies' : 'ctas';
  const prefix = kind === 'hook' ? 'H' : kind === 'body' ? 'B' : 'C';
  const list = Array.isArray(target.data[key]) ? (target.data[key] as Record<string, unknown>[]) : [];
  if (list.length <= 1) return { error: `Impossible de supprimer le dernier ${kind} : gardez toujours au moins un ${kind}.` };
  if (!list.some((v) => String(v.numero) === numero)) return { error: `${numero} introuvable` };

  const combo = String(target.data.combinaisonActive || 'H1 + B1 + C1').split('+').map((s) => s.trim());
  const activeIndex = kind === 'hook' ? 0 : kind === 'body' ? 1 : 2;
  const isActive = combo[activeIndex] === numero;
  const remaining = list.filter((v) => String(v.numero) !== numero);
  if (isActive) {
    if (!replacement || !remaining.some((v) => String(v.numero) === replacement)) {
      return {
        error: `${numero} est actif : choisissez un remplacement.`,
        choices: remaining.map((v) => String(v.numero)),
      };
    }
    combo[activeIndex] = replacement;
  }
  const nextData = withAssembledVersion({
    ...target.data,
    [key]: remaining,
    combinaisonActive: combo.join(' + '),
  });
  await prisma.workflowElement.update({
    where: { id: target.id },
    data: { data: JSON.stringify(nextData), previousData: JSON.stringify(target.data), status: 'VALIDATED', source: 'human' },
  });
  const saved = await saveRedactionStudy(requestId, {}, createdById, 'manual');
  return { element: { ...target, data: nextData }, state: saved.state, invalidated: saved.invalidated, prefix };
}
