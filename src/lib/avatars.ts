// Types et helpers « avatars » — utilisés côté serveur (étude de marché, API)
// ET côté client (interface d'édition). Ne doit importer aucun module Node.

export type AvatarVerbatim = { text: string; source: string; url?: string };

export type AvatarDraft = {
  name: string;
  demographics: string;
  problem: string;
  situation: string;
  psychology: string;
  targetService: string;
  verbatims: AvatarVerbatim[];
};

/** Avatar tel qu'affiché/édité dans l'interface. */
export type AvatarItem = AvatarDraft & {
  id?: string;
  order?: number;
};

export type AvatarRecord = {
  id: string;
  order: number;
  name: string;
  demographics?: string | null;
  problem: string;
  situation: string;
  psychology: string;
  targetService?: string | null;
  verbatims?: string | null;
};

export function safeParseVerbatims(json?: string | null): AvatarVerbatim[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Convertit les lignes de base de données en objets éditables. */
export function normalizeAvatars(records?: AvatarRecord[] | null): AvatarItem[] {
  return (records || []).map((a) => ({
    id: a.id,
    order: a.order,
    name: a.name || '',
    demographics: a.demographics || '',
    problem: a.problem || '',
    situation: a.situation || '',
    psychology: a.psychology || '',
    targetService: a.targetService || '',
    verbatims: safeParseVerbatims(a.verbatims),
  }));
}

/** Rendu Markdown des avatars — injecté dans le contexte des étapes suivantes. */
export function renderAvatarsMarkdown(avatars: AvatarRecord[]): string {
  if (!avatars.length) return '';
  const lines: string[] = ['## Avatars à cibler en publicité', ''];
  for (const a of avatars) {
    lines.push(`### ${a.order}. ${a.name}`);
    if (a.demographics) lines.push(`- **Profil :** ${a.demographics}`);
    lines.push(`- **Problème spécifique :** ${a.problem}`);
    if (a.situation) lines.push(`- **Profil situationnel :** ${a.situation}`);
    if (a.psychology) lines.push(`- **Profil psychologique :** ${a.psychology}`);
    if (a.targetService) lines.push(`- **Service visé :** ${a.targetService}`);
    const quotes = safeParseVerbatims(a.verbatims);
    if (quotes.length) {
      lines.push('- **Verbatims prospects (mots pour mots) :**');
      for (const q of quotes) lines.push(`  > « ${q.text} » — ${q.source}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function avatarIsEmpty(a: AvatarItem): boolean {
  return (
    !a.name.trim() &&
    !a.problem.trim() &&
    !a.situation.trim() &&
    !a.psychology.trim() &&
    !a.demographics.trim() &&
    !a.targetService.trim() &&
    a.verbatims.length === 0
  );
}
