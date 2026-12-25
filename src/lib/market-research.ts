// Étude de marché (étape 1 — « Services & avatars »).
// 1. Recherche réelle sur les forums (Reddit) : questions et avis de prospects,
//    cités mot pour mot.
// 2. Analyse IA (Claude) : définition de tous les avatars à cibler en publicité
//    pour le marché nord-américain (Canada + États-Unis).

import { callClaude } from '@/lib/ai';
import { companyLanguageLabel, labelOf, SERVICE_TYPES } from '@/lib/constants';
import { ELEMENT_CONFIGS, type ElementData } from '@/lib/elements';

export type MarketServiceRow = {
  order: number;
  description: string;
  serviceType: string;
  coverageArea?: string | null;
  languages: string;
  activity: string;
  extraContext?: string | null;
};

export type MarketRequestRow = {
  companyName: string;
  languages: string;
  websiteUrl?: string | null;
  facebookUrl?: string | null;
  instagramUrl?: string | null;
  socialProofText?: string | null;
  extraContext?: string | null;
  services: MarketServiceRow[];
};

export type MarketResearchResult = {
  content: string;
  /** Fiches avatars au format structuré (champs AV-xx) — le serveur leur attribue leurs IDs stables. */
  avatars: ElementData[];
  /** Nombre de verbatims réellement collectés sur les forums */
  sourceHits: number;
  /** Forums interrogés avec succès, ex : ["r/HomeImprovement", "Hacker News"] */
  sources: string[];
  /** Requêtes envoyées aux forums */
  queries: string[];
  /** Détails de la collecte (succès et échecs) */
  notes: string[];
  /** Précision affichée à l'utilisateur si la génération a dégradé */
  warning?: string;
  /** Réponse brute de l'IA conservée pour diagnostic si le parsing échoue */
  debug?: string;
};

/** Discussion de forum récupérée (Reddit, Stack Exchange, Hacker News…). */
export type ProspectPost = {
  title: string;
  body: string;
  /** Source affichée, ex : "r/HomeImprovement", "diy.stackexchange.com" */
  source: string;
  url: string;
  score: number;
};

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const REDDIT_UA = 'marketing-os/1.0 (étude de marché automatisée; admin@local.test)';
const MAX_QUERIES = 3;
const POSTS_PER_QUERY = 10;
const MAX_POSTS = 24;

/** Sites Stack Exchange utilisables (vérifiés) et leur rattachement au type de service. */
const SE_SITES = ['diy', 'superuser', 'money', 'webmasters', 'softwareengineering'];

async function fetchText(url: string, ua: string, accept: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': ua,
        Accept: accept,
        'Accept-Language': 'en-US,en;q=0.9',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function fetchJson(url: string, ua = BROWSER_UA, accept = 'application/json'): Promise<any | null> {
  const text = await fetchText(url, ua, accept);
  if (!text || text.trimStart().startsWith('<')) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function stripHtml(html: string): string {
  return String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Reddit — questions et avis de prospects, mot pour mot. */
async function searchReddit(query: string, limit = POSTS_PER_QUERY): Promise<ProspectPost[]> {
  const qs = `q=${encodeURIComponent(query)}&limit=${limit}&sort=relevance&t=5&raw_json=1`;
  for (const host of ['https://www.reddit.com', 'https://old.reddit.com']) {
    const json = await fetchJson(`${host}/search.json?${qs}`, REDDIT_UA, 'application/json');
    const children = json?.data?.children;
    if (!Array.isArray(children)) continue;
    const posts = children
      .map((c: any) => {
        const d = c?.data || {};
        return {
          title: String(d.title || '').trim(),
          body: clip(String(d.selftext || ''), 700),
          source: d.subreddit ? `r/${String(d.subreddit)}` : 'Reddit',
          url: d.permalink ? `https://www.reddit.com${d.permalink}` : '',
          score: Number(d.score || 0),
        } satisfies ProspectPost;
      })
      .filter((p) => p.title);
    if (posts.length) return posts;
  }
  return [];
}

/** Stack Exchange — questions/réponses de prospects et de praticiens. */
async function searchStackExchange(query: string, site: string): Promise<ProspectPost[]> {
  const url =
    `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance` +
    `&pagesize=${POSTS_PER_QUERY}&q=${encodeURIComponent(query)}&site=${site}&filter=withbody`;
  const json = await fetchJson(url);
  const items = json?.items;
  if (!Array.isArray(items)) return [];
  return items
    .map((it: any) => ({
      title: stripHtml(String(it.title || '')),
      body: clip(stripHtml(String(it.body || '')), 700),
      source: `${site}.stackexchange.com`,
      url: String(it.link || ''),
      score: Number(it.score || 0),
    }))
    .filter((p) => p.title);
}

/** Hacker News — discussions et commentaires de prospects. */
async function searchHackerNews(query: string): Promise<ProspectPost[]> {
  const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&hitsPerPage=${POSTS_PER_QUERY}`;
  const json = await fetchJson(url);
  const hits = json?.hits;
  if (!Array.isArray(hits)) return [];
  return hits
    .map((h: any) => ({
      title: stripHtml(String(h.title || h.story_title || '')),
      body: clip(stripHtml(String(h.comment_text || h.story_text || '')), 700),
      source: 'Hacker News',
      url: h.objectID ? `https://news.ycombinator.com/item?id=${h.objectID}` : '',
      score: Number(h.points || 0),
    }))
    .filter((p) => p.title);
}

/** Sites Stack Exchange pertinents selon le type de service. */
function seSitesFor(request: MarketRequestRow): string[] {
  const types = new Set(request.services.map((s) => s.serviceType));
  const picked: string[] = [];
  if (types.has('RESIDENTIEL')) picked.push('diy');
  if (types.has('EN_LIGNE_PARTICULIERS')) picked.push('superuser', 'money');
  if (types.has('EN_LIGNE_ENTREPRISES')) picked.push('softwareengineering', 'webmasters');
  for (const s of SE_SITES) if (!picked.includes(s)) picked.push(s);
  return picked.slice(0, 2);
}

/** Requêtes de base dérivées des services saisis manuellement. */
export function buildQueries(request: MarketRequestRow): string[] {
  const queries: string[] = [];
  const seen = new Set<string>();
  const push = (q: string) => {
    const clean = q.replace(/\s+/g, ' ').trim();
    if (clean.length < 12 || seen.has(clean)) return;
    seen.add(clean);
    queries.push(clean);
  };

  for (const s of request.services) {
    const desc = s.description.replace(/\s+/g, ' ').trim().slice(0, 90);
    if (desc) {
      push(`${desc} advice experience`);
      push(`${desc} worth it or regret`);
    }
    if (s.coverageArea) push(`${desc} ${s.coverageArea} recommendations`);
  }
  if (request.services.length === 0) {
    push(`${request.companyName} customer reviews complaints`);
  }
  if (request.socialProofText) {
    push(`${request.companyName} reviews`);
  }

  return queries.slice(0, MAX_QUERIES);
}

export type VoiceCollection = {
  posts: ProspectPost[];
  sources: string[];
  notes: string[];
  queries: string[];
};

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'and', 'or', 'for', 'to', 'in', 'on', 'with', 'at', 'by',
  'de', 'la', 'le', 'les', 'des', 'et', 'en', 'pour', 'du', 'un', 'une', 'au', 'aux',
]);

/** Mots-clés courts et sans accents — les forums (Canada/US) sont majoritairement en anglais. */
export function shortKeywords(text: string, max = 5): string {
  const words = stripAccents(String(text || '').toLowerCase())
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !STOPWORDS.has(w));
  return words.slice(0, max).join(' ');
}

/** Lexique FR → EN pour interroger les forums nord-américains. */
const FR_EN: Record<string, string> = {
  climatisation: 'air conditioning', climatisations: 'air conditioning', climatiseur: 'air conditioner',
  reparation: 'repair', reparations: 'repairs', installer: 'install', installation: 'installation',
  systeme: 'system', systemes: 'systems', residentiel: 'residential', residentiels: 'residential',
  residents: 'residential', service: 'service',
  proprietaire: 'homeowner', maison: 'house', maisons: 'houses', toiture: 'roofing', toit: 'roof',
  plomberie: 'plumbing', plombier: 'plumber', electricien: 'electrician', electricite: 'electrical',
  chauffage: 'heating', fournaise: 'furnace', pompe: 'pump', chaleur: 'heat', fenetre: 'window',
  fenetres: 'windows', cuisine: 'kitchen', salle: 'bathroom', bain: 'bathroom', renovation: 'renovation',
  entretien: 'maintenance', nettoyage: 'cleaning', demenagement: 'moving', jardinage: 'landscaping',
  peinture: 'painting', plancher: 'flooring', isolation: 'insulation', piscine: 'pool', securite: 'security',
  alarme: 'alarm', gouttiere: 'gutter', thermostat: 'thermostat', economie: 'savings', cout: 'cost',
  prix: 'price', devis: 'quote', soumission: 'quote', entreprise: 'business', services: 'service',
  client: 'customer', clients: 'customers', avis: 'reviews', probleme: 'problem',
  urgence: 'emergency', saisonnier: 'seasonal', annuel: 'annual',
  marketing: 'marketing', publicite: 'advertising', publicites: 'ads', site: 'website', web: 'website',
  video: 'video', photographie: 'photography', photo: 'photo', comptabilite: 'accounting',
  conseil: 'consulting', formation: 'training', cours: 'class', tutorat: 'tutoring',
  garde: 'childcare', enfant: 'kids', animaux: 'pets', animal: 'pet', voiture: 'car', auto: 'car',
  vehicule: 'vehicle', ordinateur: 'computer', telephone: 'phone', logiciel: 'software',
  marque: 'brand', vente: 'sales', achat: 'purchase', garantie: 'warranty',
  delai: 'delay', attente: 'waiting', qualite: 'quality', experience: 'experience',
};
/** Traduit (approximativement) la description du service en mots-clés anglais. */
export function englishQuery(request: MarketRequestRow, max = 6): string {
  const desc = request.services[0]?.description || request.companyName;
  const tokens = stripAccents(String(desc).toLowerCase()).split(/[^a-z0-9]+/).filter(Boolean);
  const translated = tokens.map((t) => FR_EN[t] || t);
  const words = translated
    .join(' ')
    .split(/\s+/)
    .filter((w) => w && !STOPWORDS.has(w));
  return [...new Set(words)].slice(0, max).join(' ');
}

/**
 * Requêtes COURTES pour Stack Exchange et Hacker News : ces moteurs
 * n'acceptent que 2 à 4 mots-clés pertinents, sinon ils ne retournent rien.
 */
export function buildShortQueries(request: MarketRequestRow): string[] {
  const desc = request.services[0]?.description || request.companyName;
  const tokens = stripAccents(String(desc).toLowerCase()).split(/[^a-z0-9]+/).filter(Boolean);

  const translated = [...new Set(tokens.map((t) => FR_EN[t] || t).filter((w) => !STOPWORDS.has(w)))];
  const multiWord = translated.filter((w) => w.includes(' '));
  const singles = translated.filter((w) => !w.includes(' '));
  const ordered = [...multiWord, ...singles];
  const plain = shortKeywords(desc, 5);

  const candidates: string[] = [];
  const push = (q: string) => {
    const clean = q.replace(/\s+/g, ' ').trim();
    if (clean.length < 4 || candidates.includes(clean)) return;
    candidates.push(clean);
  };

  if (ordered.length >= 2) push(`${ordered[0]} ${ordered[1]}`);
  if (ordered[0]) push(ordered[0]);
  if (plain) push(plain);
  if (ordered.length >= 3) push(`${ordered.slice(0, 3).join(' ')}`);
  push(shortKeywords(desc, 3));
  push(shortKeywords(request.companyName, 3));

  return candidates.slice(0, 4);
}

/** Requête de repli courte, utilisée si la requête détaillée ne retourne rien. */
export function fallbackQuery(request: MarketRequestRow): string {
  const desc = request.services[0]?.description || request.companyName;
  const keys = shortKeywords(desc, 4);
  if (keys && keys.length >= 8) return `${keys} advice`;
  return `${shortKeywords(request.companyName, 4)} customer reviews`.trim();
}

/** Liste ordonnée de requêtes candidates : détaillée → anglaise → courte. */
export function buildCandidateQueries(request: MarketRequestRow): string[] {
  const base = buildQueries(request);
  const out: string[] = [];
  for (const q of [base[0] || '', englishQuery(request), fallbackQuery(request)]) {
    const clean = q.replace(/\s+/g, ' ').trim();
    if (clean.length >= 6 && !out.includes(clean)) out.push(clean);
  }
  if (!out.length) out.push(`${shortKeywords(request.companyName, 4)} reviews`.trim());
  return out;
}

/**
 * Collecte « ce que disent les prospects » sur les forums.
 * Reddit d'abord (requêtes détaillées), puis Stack Exchange et Hacker News
 * (requêtes courtes) si Reddit est inaccessible.
 */
export async function collectProspectVoice(request: MarketRequestRow): Promise<VoiceCollection> {
  const notes: string[] = [];
  const posts: ProspectPost[] = [];
  const seenTitles = new Set<string>();

  const add = (list: ProspectPost[]) => {
    for (const p of list) {
      const key = p.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').slice(0, 70);
      if (!key || seenTitles.has(key)) continue;
      seenTitles.add(key);
      posts.push(p);
    }
  };

  const longQueries = buildQueries(request);
  const shortQueries = buildShortQueries(request);
  const targetCount = 8;

  // 1. Reddit — marché nord-américain (Canada / États-Unis), requêtes détaillées.
  const redditCandidates = [...longQueries.map((q) => `${q} Canada OR US`), ...shortQueries.slice(0, 1)];
  for (const q of redditCandidates.slice(0, 3)) {
    if (posts.length >= targetCount) break;
    add(await searchReddit(q));
  }
  const redditHits = posts.length;
  if (redditHits > 0) {
    notes.push(`Reddit : ${redditHits} discussion(s) récupérée(s).`);
  } else {
    notes.push('Reddit inaccessible depuis ce réseau (blocage 403) : bascule sur les autres forums.');
  }

  // 2. Stack Exchange — questions réelles de prospects et de praticiens.
  const seSites = seSitesFor(request);
  let seHits = 0;
  for (const site of seSites) {
    if (posts.length >= targetCount) break;
    for (const q of shortQueries) {
      const found = await searchStackExchange(q, site);
      if (found.length) {
        add(found);
        seHits += found.length;
        break;
      }
    }
  }
  if (seHits > 0) notes.push(`Stack Exchange : ${seHits} question(s)/réponse(s) récupérée(s).`);

  // 3. Hacker News — discussions et commentaires.
  if (posts.length < targetCount) {
    const beforeHn = posts.length;
    for (const q of shortQueries) {
      const hn = await searchHackerNews(q);
      if (hn.length) {
        add(hn);
        break;
      }
    }
    const hnHits = posts.length - beforeHn;
    if (hnHits > 0) notes.push(`Hacker News : ${hnHits} message(s) récupéré(s).`);
  }

  if (!posts.length) {
    notes.push('Aucune source externe n’a répondu : l’analyse s’appuiera sur les informations saisies.');
    if (request.languages !== 'EN') {
      notes.push('Conseil : les forums nord-américains étant surtout anglophones, une description de service en anglais donnera davantage de verbatims.');
    }
  }

  const trimmed = posts.slice(0, MAX_POSTS);
  const sources = [...new Set(trimmed.map((p) => p.source))];

  return { posts: trimmed, sources, notes, queries: [...longQueries, ...shortQueries] };
}


function clip(text: string, max: number) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** Champs des fiches avatars, générés depuis la config (une seule source de vérité). */
const AVATAR_FIELDS = ELEMENT_CONFIGS.profile.fields.filter((f) => f.type !== 'file');

/** Libellé court d'une fiche pour le résumé : le problème, à défaut de la description. */
function avatarLabel(a: ElementData): string {
  const problem = typeof a.probleme === 'string' ? a.probleme : '';
  const description = typeof a.description === 'string' ? a.description : '';
  return clip(problem || description || 'Avatar', 80);
}

/** Liste des champs avec leur libellé — injectée dans le prompt. */
function avatarFieldList(): string {
  return AVATAR_FIELDS.map((f) => {
    const hint = f.type === 'select' && f.options ? ` (${f.options.join(' | ')})` : f.type === 'list' ? ' (liste)' : '';
    return `- ${f.key} : ${f.label}${hint}`;
  }).join('\n');
}

/** Gabarit JSON des fiches, généré depuis la config pour rester toujours synchrone. */
function avatarJsonTemplate(): string {
  const entries = AVATAR_FIELDS.map((f) => {
    if (f.type === 'select') return `        "${f.key}": "${f.options?.[0] ?? ''}"`;
    if (f.type === 'list') return `        "${f.key}": ["…"]`;
    return `        "${f.key}": "…"`;
  });
  return `{
  "summary": "<Markdown : étude de marché — marché cible, verbatims clés et ce qu’ils révèlent, problèmes récurrents, opportunités, puis un court paragraphe par avatar>",
  "avatars": [
    {
${entries.join(',\n')}
    }
  ]
}`;
}

function buildPrompt(request: MarketRequestRow, voice: VoiceCollection) {
  const servicesText =
    request.services.length > 0
      ? request.services
          .map(
            (s) =>
              `${s.order}. [${labelOf(SERVICE_TYPES, s.serviceType)}] ${s.description}` +
              (s.coverageArea ? ` — périmètre : ${s.coverageArea}` : '') +
              ` — activité : ${s.activity === 'SAISONNIERE' ? 'saisonnière' : 'annuelle'}` +
              (s.extraContext ? ` — contexte : ${clip(s.extraContext, 300)}` : ''),
          )
          .join('\n')
      : 'Aucun service détaillé.';

  const notesText = voice.notes.length ? voice.notes.map((n) => `- ${n}`).join('\n') : '- Aucune note.';

  const verbatimsText =
    voice.posts.length > 0
      ? voice.posts
          .map(
            (p, i) =>
              `[${i + 1}] ${p.source} — « ${clip(p.title, 160)} »${p.score ? ` (${p.score} ↑)` : ''}${p.url ? ` ${p.url}` : ''}\n` +
              (p.body ? `    ${clip(p.body, 600)}` : ''),
          )
          .join('\n')
      : 'Aucun verbatim collecté automatiquement.';

  return `Tu es l’Architecte de l’avatar client d’une agence marketing nord-américaine.

## Informations saisies manuellement
- Compagnie : ${request.companyName}
- Langue(s) : ${companyLanguageLabel(request.languages)}
- Site web : ${request.websiteUrl || 'N/A'}
- Facebook : ${request.facebookUrl || 'N/A'}
- Instagram : ${request.instagramUrl || 'N/A'}
- Preuve sociale : ${clip(request.socialProofText || 'N/A', 500)}
- Contexte supplémentaire : ${clip(request.extraContext || 'N/A', 800)}

### Services offerts
${servicesText}

## Recherche en ligne effectuée (forums — mots pour mots)
Sources interrogées : ${voice.sources.length ? voice.sources.join(' · ') : 'aucune'}.

${notesText}

${verbatimsText}

## Mission
Mène une étude de marché pour le Canada et les États-Unis, puis définis TOUS les avatars à cibler en publicité pour ces services.

Contraintes :
- Chaque fiche décrit UN SEUL PROBLÈME précis que le service peut régler : deux fiches ne doivent jamais partager un problème.
- Si l’entreprise cible le français ET l’anglais : produis DEUX fiches PAR problème — même problème, l’une avec langue "Français", l’autre avec langue "Anglais" (formulations et verbatims dans la langue de la fiche).
- Reprends le langage réel des prospects (verbatim) mot pour mot dans les champs concernés : problemeFormule, situationFormulee, sentiment, prejuges.
- Cible le marché nord-américain (Canada et États-Unis) : âges, revenus, localisation et habitudes cohérents.
- serviceCible : aligne chaque fiche sur le bon service ("S-01", "S-02"… selon la liste des services ci-dessus) ; laisse ce champ vide si tu hésites (le serveur appliquera le défaut).
- Propose entre 4 et 6 problèmes distincts (pas de recouvrement).
- Le summary doit être CONCIS : maximum 250 mots, pas de longue introduction.
- Si le format te semble trop long, réduis le nombre de fiches ou la longueur des champs plutôt que de couper ta réponse : le JSON doit être complet et se terminer par }.

Champs de chaque fiche (clés exactes) :
${avatarFieldList()}

Réponds UNIQUEMENT avec un JSON valide, sans texte autour :
${avatarJsonTemplate()}`;
}

function stripCodeFences(text: string) {
  return text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
}

/** Fiches de secours utilisées si l'IA est indisponible ou renvoie un JSON illisible. */
function fallbackAvatars(request: MarketRequestRow): ElementData[] {
  const first = request.services[0]?.description || request.companyName;
  const area = request.services[0]?.coverageArea || 'votre région';
  return [
    {
      description: '30-50 ans, actif, revenu moyen, urbain. Manque de temps, veut l’immédiat.',
      probleme: `Besoin rapide de ${clip(first, 60)} sans perdre de temps.`,
      problemeFormule: '« Il me faut ça vite, je n’ai pas une heure à perdre. »',
      situationDesiree: 'Être pris en charge aujourd’hui, sans démarches inutiles.',
      histoire: `Manque de temps, veut une prise en charge immédiate à ${area}.`,
      sentiment: 'Stressé par l’urgence, veut que ce soit réglé maintenant.',
      prejuges: '« Ils promettent toujours vite et livrent lentement. »',
      croyance: 'Un professionnel disponible immédiatement réglera le problème.',
      realite: 'Un créneau confirmé, un devis clair et un suivi ponctuel.',
      conscience: 'Conscient du problème, inconscient de la solution',
      clientele: 'Services aux particuliers',
    },
    {
      description: '40-60 ans, propriétaire, familiale, prudent avec son budget.',
      probleme: 'Peur de choisir le mauvais fournisseur et de regretter sa dépense.',
      problemeFormule: '« Je veux être sûr de ne pas me faire avoir. »',
      situationDesiree: 'Travailler avec quelqu’un de fiable, référencé, qui assume son travail.',
      histoire: 'Compare plusieurs options avant de décider, demande des références.',
      sentiment: 'Méfiant mais motivé : il veut la tranquillité d’esprit.',
      prejuges: '« Les avis en ligne sont achetés, je n’y crois plus. »',
      croyance: 'Des preuves et une garantie éviteront la mauvaise surprise.',
      realite: 'Des témoignages vérifiables, une garantie écrite, un devis détaillé.',
      conscience: 'Conscient de la solution (s’informe)',
      clientele: 'Services aux particuliers',
    },
    {
      description: '25-40 ans, sensible au prix, recherche en ligne avant d’acheter.',
      probleme: 'Difficile de comparer les offres et de comprendre les vrais coûts.',
      problemeFormule: '« Personne ne m’explique ce que je paie réellement. »',
      situationDesiree: 'Comparer clairement et choisir le meilleur rapport qualité-prix.',
      histoire: 'Passe du temps sur les forums et les avis avant de contacter.',
      sentiment: 'Frustré par le manque de transparence des devis.',
      prejuges: '« Le moins cher finit toujours par coûter plus cher. »',
      croyance: 'Un comparatif honnête lui fera gagner du temps et de l’argent.',
      realite: 'Des prix affichés, des options explicites, aucun frais caché.',
      conscience: 'Conscient du problème, inconscient de la solution',
      clientele: 'Services aux entreprises',
    },
    {
      description: 'Tous âges, imprévisible, déclencheur soudain. Décide vite.',
      probleme: `Problème qui ne peut pas attendre : ${clip(first, 60)}.`,
      problemeFormule: '« C’est urgent, il faut que quelqu’un vienne aujourd’hui. »',
      situationDesiree: 'Une solution disponible immédiatement, souvent le jour même.',
      histoire: 'Recherche une solution disponible immédiatement après le déclencheur.',
      sentiment: 'Stressé, décide vite, récompense la disponibilité et la proximité.',
      prejuges: '« Personne ne se déplace assez vite en cas d’urgence. »',
      croyance: 'Le premier disponible réglera le problème au plus vite.',
      realite: 'Un créneau réellement confirmé et une équipe joignable.',
      conscience: 'Conscient de l’offre (prêt à acheter)',
      clientele: 'Services aux particuliers',
    },
  ];
}

function parseAvatars(text: string): { summary: string; avatars: ElementData[] } | null {
  const cleaned = stripCodeFences(text);
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;

  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    const list = Array.isArray(parsed?.avatars) ? parsed.avatars : [];
    if (!list.length) return null;

    const avatars: ElementData[] = [];
    for (const item of list.slice(0, 12)) {
      if (!item || typeof item !== 'object') continue;
      const data: ElementData = {};
      for (const f of AVATAR_FIELDS) {
        const value = item[f.key];
        if (value === undefined || value === null) continue;
        if (f.type === 'list') {
          const values = (Array.isArray(value) ? value : String(value).split(/[,;]+/))
            .map((v) => clip(String(v), 300))
            .filter(Boolean);
          if (values.length) data[f.key] = values;
        } else {
          const textValue = clip(String(value), 4000);
          if (textValue) data[f.key] = textValue;
        }
      }
      // Le problème est le cœur de la fiche : sans lui, la fiche est inutilisable.
      if (typeof data.probleme === 'string' && data.probleme.trim()) avatars.push(data);
    }

    if (!avatars.length) return null;
    return { summary: String(parsed?.summary || '').trim(), avatars };
  } catch {
    return null;
  }
}

/** Rendu Markdown des avatars — injecté dans le contexte des étapes suivantes. */

/**
 * Exécute l'étude de marché : collecte sur les forums (Reddit en priorité),
 * puis analyse IA. Retourne le résumé Markdown et la liste des avatars.
 */
export async function runMarketResearch(request: MarketRequestRow): Promise<MarketResearchResult> {
  const voice = await collectProspectVoice(request);
  const prompt = buildPrompt(request, voice);

  let parsed: { summary: string; avatars: ElementData[] } | null = null;
  let warning: string | undefined;
  let debug: string | undefined;

  if (process.env.CLAUDE_API_KEY) {
    try {
      const raw = await callClaude(prompt, 16000);
      parsed = parseAvatars(raw);
      if (!parsed) {
        warning = 'Réponse IA non exploitable (JSON illisible ou tronqué) : avatars de secours générés. Relancez l’étude de marché.';
        debug = raw.slice(0, 4000);
      }
    } catch (error: any) {
      warning = `Génération IA indisponible (${clip(error?.message || 'erreur inconnue', 140)}). Avatars de secours générés.`;
    }
  } else {
    warning = 'CLAUDE_API_KEY manquante : avatars de secours générés en mode démo.';
  }

  const avatars = parsed?.avatars || fallbackAvatars(request);
  let summary = parsed?.summary || '';

  // Les verbatims réellement collectés sur les forums doivent apparaître dans
  // les champs « mots pour mots », même quand l'IA n'en a pas cité.
  const verbatimFields = ['problemeFormule', 'situationFormulee', 'sentiment', 'prejuges'] as const;
  const hasQuotes = avatars.some((a) => verbatimFields.some((k) => typeof a[k] === 'string' && String(a[k]).trim()));
  if (!hasQuotes && voice.posts.length && avatars.length) {
    for (const [i, post] of voice.posts.slice(0, 12).entries()) {
      const target = avatars[i % avatars.length];
      const key = verbatimFields[i % verbatimFields.length];
      const quote = `« ${clip(post.body || post.title, 300)} » — ${post.source} — ${clip(post.title, 80)}`;
      const existing = typeof target[key] === 'string' ? String(target[key]) : '';
      if (existing.length > 600) continue;
      target[key] = existing ? `${existing}\n${quote}` : quote;
    }
  }

  if (!summary) {
    summary = [
      `# Étude de marché — ${request.companyName}`,
      '',
      `**Marché :** Canada et États-Unis · **Services :** ${request.services.map((s) => s.description).join(' ; ') || 'N/A'}`,
      '',
      '## Sources consultées',
      ...(voice.notes.length ? voice.notes.map((n) => `- ${n}`) : ['- Aucune source externe disponible.']),
      ...(voice.sources.length ? [`- Forums : ${voice.sources.join(' · ')}`] : []),
      ...voice.queries.map((q) => `- Requête envoyée : « ${q} »`),
      '',
      '## Synthèse',
      `${avatars.length} fiche(s) avatar ont été définies à partir des informations saisies manuellement et des verbatims collectés. Chaque fiche décrit un problème spécifique distinct.`,
      '',
      '## Avatars identifiés',
      ...avatars.map((a) => `- **${avatarLabel(a)}**`),
    ].join('\n');
  }

  // On s'assure que le résumé contient bien la section avatars pour les étapes suivantes.
  if (!/avatar/i.test(summary)) {
    summary += `\n\n## Avatars identifiés\n${avatars.map((a) => `- **${avatarLabel(a)}**`).join('\n')}`;
  }

  return {
    content: summary,
    avatars,
    sourceHits: voice.posts.length,
    sources: voice.sources,
    queries: voice.queries,
    notes: voice.notes,
    warning,
    debug,
  };
}
