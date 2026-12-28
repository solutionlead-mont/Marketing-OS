// Liens de recherche Meta Ad Library construits à partir du plan (Étape A).
// Sans dépendance serveur : utilisé par le panneau de l'étude.

export type AdCountry = 'CA' | 'US';
export type AdSearch = { query: string; country: AdCountry; url: string };

export function adLibraryUrl(query: string, country: AdCountry): string {
  const params = new URLSearchParams({
    active_status: 'active',
    ad_type: 'all',
    country,
    media_type: 'image',
    q: query,
    search_type: 'keyword_unordered',
  });
  return `https://www.facebook.com/ads/library/?${params.toString()}`;
}

/** Retire les étiquettes du plan ([FR-CA], [HYPOTHÈSE], parenthèses, « … ») d'une expression. */
export function cleanKeyword(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*(\)|$)/g, ' ')
    .replace(/…/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildAdSearches(plan: {
  pays: string;
  motsCles: { service: string[]; probleme: string[]; solution: string[] };
}): AdSearch[] {
  const seen = new Set<string>();
  const searches: AdSearch[] = [];
  for (const raw of [...plan.motsCles.service, ...plan.motsCles.probleme, ...plan.motsCles.solution]) {
    if (/À COMPLÉTER/i.test(raw)) continue;
    const query = cleanKeyword(raw);
    if (!query) continue;
    const usOnly = /EN-US|États-Unis|Etats-Unis/i.test(raw) && !/Canada/i.test(raw);
    const country: AdCountry = usOnly ? 'US' : 'CA';
    const key = `${country}|${query.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    searches.push({ query, country, url: adLibraryUrl(query, country) });
  }
  return searches;
}
