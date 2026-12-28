// Étude concurrentielle pour l'étape « Offres » (marché nord-américain).
// Source : Meta Ad Library (annonces statiques / IMAGE, Canada + États-Unis).
// La pertinence est validée sémantiquement par l'IA (même service + même problème
// d'avatar), jamais par simple correspondance de mots-clés.

import { callClaude } from '@/lib/ai';
import { englishQuery, shortKeywords, type MarketRequestRow } from '@/lib/market-research';
import type { ElementData, StructuredElement } from '@/lib/elements';

export type ResearchRequest = {
  companyName: string;
  services: Array<{ description: string }>;
};

export type CompetitorAd = {
  pageName: string;
  body: string;
  title: string;
  description: string;
  snapshotUrl: string;
  startDate: string;
  avatarCible?: string;
  offre?: string;
  message?: string;
  angle?: string;
  why?: string;
};

export type OfferResearchResult = {
  ads: CompetitorAd[];
  sources: string[];
  notes: string[];
  queries: string[];
  warning?: string;
};

function clip(text: string, max: number): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function adQueries(request: ResearchRequest, avatars: StructuredElement[]): string[] {
  const out: string[] = [];
  const push = (q: string) => {
    const clean = clip(q, 90);
    if (clean.length >= 4 && !out.includes(clean)) out.push(clean);
  };
  // englishQuery n'utilise que services[0].description / companyName.
  push(englishQuery(request as MarketRequestRow, 5));
  const first = request.services[0]?.description || request.companyName;
  push(shortKeywords(first, 4));
  for (const av of avatars.slice(0, 2)) {
    const problem = typeof av.data.probleme === 'string' ? av.data.probleme : '';
    if (problem) push(shortKeywords(problem, 4));
  }
  return out.slice(0, 3);
}

/** Requête Graph API /ads_archive — annonces statiques actives CA/US. */
async function fetchAdsArchive(query: string, token: string): Promise<CompetitorAd[]> {
  const fields = 'page_name,ad_creative_body,ad_creative_link_title,ad_creative_link_description,ad_snapshot_url,ad_delivery_start_time';
  const url = `https://graph.facebook.com/v21.0/ads_archive?${new URLSearchParams({
    search_terms: query,
    ad_reached_countries: "['CA','US']",
    ad_type: 'IMAGE',
    active_status: 'active',
    fields,
    limit: '25',
    access_token: token,
  })}`;

  const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 250);
    throw new Error(`Meta Ad Library ${res.status}: ${detail}`);
  }
  const json: any = await res.json().catch(() => null);
  const data = Array.isArray(json?.data) ? json.data : [];
  return data.map((ad: any) => ({
    pageName: String(ad.page_name || ''),
    body: clip(ad.ad_creative_body || '', 600),
    title: clip(ad.ad_creative_link_title || '', 160),
    description: clip(ad.ad_creative_link_description || '', 300),
    snapshotUrl: String(ad.ad_snapshot_url || ''),
    startDate: String(ad.ad_delivery_start_time || ''),
  })).filter((ad: CompetitorAd) => ad.body || ad.title || ad.description);
}

/** Filtre sémantique : ne garde que les annonces du même service/pour le même avatar. */
async function selectRelevantAds(
  ads: CompetitorAd[],
  avatars: StructuredElement[],
): Promise<{ ads: CompetitorAd[]; notes: string[] }> {
  if (!process.env.CLAUDE_API_KEY) {
    return { ads: [], notes: ['Claude indisponible : filtrage sémantique des annonces impossible.'] };
  }
  const brief = avatars
    .map((av) => {
      const d: ElementData = av.data;
      return `- ${av.stableId} [${d.langue || '?'}] : problème « ${d.probleme || '?'} » ; formulation « ${d.problemeFormule || '?'} » ; hésitations délai/résultat/budget/efforts : ${d.hesitationDelai || '—'} / ${d.hesitationResultat || '—'} / ${d.hesitationBudget || '—'} / ${d.hesitationEfforts || '—'}`;
    })
    .join('\n');

  const list = ads.map((ad, i) =>
    `[${i}] Page: ${ad.pageName || '?'} | Texte: ${ad.body || '—'} | Titre: ${ad.title || '—'} | Description: ${ad.description || '—'}`,
  ).join('\n');

  const prompt = `Tu es analyste publicitaire pour le marché nord-américain (Canada / États-Unis).
Voici nos avatars ciblés (un problème précis par fiche) :
${brief}

Voici des annonces statiques (image) récupérées dans la Meta Ad Library :
${list}

Mission : ne retiens QUE les annonces qui promeuvent VRAIMENT le même service et parlent VRAIMENT du problème/des hésitations d'au moins un avatar ci-dessus. Une simple coïncidence de mot-clé ne suffit PAS : une annonce hors sujet, d'une autre catégorie de service ou pour un autre problème doit être écartée.

Réponds UNIQUEMENT avec un JSON valide :
{"ads":[{"index":0,"avatarCible":"AV-01","offre":"<offre ou promesse proposée>","message":"<message/hook clé>","angle":"<angle créatif>","why":"<pourquoi c'est pertinent pour cet avatar>"}]}
Si aucune annonce n'est pertinente, réponds {"ads":[]}.`;

  try {
    const raw = await callClaude(prompt, 4000);
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start < 0 || end <= start) return { ads: [], notes: ['Filtrage sémantique : réponse IA illisible.'] };
    const parsed = JSON.parse(raw.slice(start, end + 1));
    const selected: CompetitorAd[] = [];
    for (const item of Array.isArray(parsed?.ads) ? parsed.ads : []) {
      const idx = Number(item?.index);
      const base = ads[idx];
      if (!base || !Number.isInteger(idx)) continue;
      selected.push({
        ...base,
        avatarCible: String(item.avatarCible || ''),
        offre: clip(String(item.offre || ''), 300),
        message: clip(String(item.message || ''), 400),
        angle: clip(String(item.angle || ''), 160),
      });
    }
    return {
      ads: selected.slice(0, 12),
      notes: [`Meta Ad Library : ${ads.length} annonce(s) statique(s) CA/US examinée(s), ${selected.length} pertinente(s) retenue(s) après filtrage sémantique.`],
    };
  } catch (error: any) {
    return { ads: [], notes: [`Filtrage sémantique indisponible : ${clip(error?.message || 'erreur IA', 140)}`] };
  }
}

/** Collecte + analyse sémantique des annonces concurrentielles. */
export async function collectOfferResearch(
  request: ResearchRequest,
  avatars: StructuredElement[],
): Promise<OfferResearchResult> {
  const token = process.env.META_AD_LIBRARY_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN;
  const queries = adQueries(request, avatars);
  if (!token) {
    return {
      ads: [],
      sources: [],
      notes: ['Meta Ad Library : aucun jeton d’accès configuré.'],
      queries,
      warning:
        'Étude concurrentielle Meta Ad Library indisponible : configurez META_AD_LIBRARY_ACCESS_TOKEN (Graph API /ads_archive, annonces IMAGE, CA/US). Aucune sélection par mots-clés seule n’a été appliquée ; les offres sont dérivées des hésitations des avatars.',
    };
  }

  const ads: CompetitorAd[] = [];
  const seen = new Set<string>();
  const notes: string[] = [];
  for (const q of queries) {
    try {
      const batch = await fetchAdsArchive(q, token);
      let added = 0;
      for (const ad of batch) {
        const key = `${ad.pageName}|${ad.body.slice(0, 120)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        ads.push(ad);
        added++;
      }
      notes.push(`Meta Ad Library (« ${q} ») : ${added} annonce(s) statique(s) CA/US.`);
    } catch (error: any) {
      notes.push(`Meta Ad Library (« ${q} ») : ${clip(error?.message || 'erreur', 160)}`);
    }
  }

  if (!ads.length) {
    return {
      ads: [],
      sources: [],
      notes,
      queries,
      warning: 'Meta Ad Library n’a renvoyé aucune annonce exploitable pour ces requêtes ; les offres sont dérivées des hésitations des avatars.',
    };
  }

  const relevant = await selectRelevantAds(ads, avatars);
  return {
    ads: relevant.ads,
    sources: relevant.ads.length ? ['Meta Ad Library (CA/US, annonces IMAGE)'] : [],
    notes: [...notes, ...relevant.notes],
    queries,
    warning: relevant.ads.length ? undefined : 'Aucune annonce concurrente réellement pertinente (même service/avatar) n’a été trouvée dans la Meta Ad Library ; aucune correspondance par mots-clés seule n’a été retenue.',
  };
}
