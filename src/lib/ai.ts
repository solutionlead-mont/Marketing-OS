import { promises as fs } from 'fs';
import path from 'path';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { WORKFLOW_STEPS } from './workflow';

export type PreviousStep = { title: string; content: string | null };

export type GeneratedImage = {
  name: string;
  objective: string;
  components: string[];
  prompt: string;
  url: string;
  provider: 'gemini' | 'demo';
};

export type StepArtifacts = {
  content: string;
  images?: GeneratedImage[];
};

export async function ensureWorkflowSteps(requestId: string) {
  const existing = await prisma.workflowStep.findMany({ where: { requestId } });
  if (existing.length > 0) return;

  await prisma.workflowStep.createMany({
    data: WORKFLOW_STEPS.map((s) => ({
      requestId,
      stepKey: s.key,
      stepOrder: s.order,
      title: s.title,
      status: 'PENDING',
      content: '',
    })),
  });
}

export function buildStepPrompt(
  stepKey: string,
  request: {
    companyName: string;
    service: string;
    region: string;
    extraContext?: string | null;
    mainTypography?: string | null;
    secondaryTypography?: string | null;
    primaryColor?: string | null;
    secondaryColor?: string | null;
    logoPath?: string | null;
  },
  previous: PreviousStep[],
) {
  const previousText =
    previous
      .filter((p) => p.content && p.content.trim())
      .map((p) => `### ${p.title}\n${p.content}`)
      .join('\n\n') || 'Aucune étape validée pour le moment.';

  const base = `Contexte client:
- Compagnie: ${request.companyName}
- Service: ${request.service}
- Région: ${request.region}
- Contexte: ${request.extraContext || 'N/A'}
- Typographie principale: ${request.mainTypography || 'N/A'}
- Typographie secondaire: ${request.secondaryTypography || 'N/A'}
- Couleur principale: ${request.primaryColor || 'N/A'}
- Couleur secondaire: ${request.secondaryColor || 'N/A'}
- Logo: ${request.logoPath || 'Non fourni'}

Résultats des étapes précédentes (déjà validées par un humain):
${previousText}
`;

  const byStep: Record<string, string> = {
    profile: `${base}\nTu es l’agent responsable de l’étude de marché. Produis un profil marketing structuré en Markdown: audience cible, douleurs, désirs, objections, concurrence locale, opportunités et angles de communication. Intègre explicitement Reddit et Facebook Ads (Meta Ads Library) comme références d’étude de marché, avec un focus sur le marché canadien (communautés Reddit pertinentes, types d’annonces Facebook Ads observables, messages/offres/angles qui reviennent). Sois concret et actionnable.`,
    strategy: `${base}\nTu es l’agent responsable de la stratégie marketing. Propose en Markdown: positionnement, promesse centrale, angle principal, canaux prioritaires et plan d’action simple sur 30 jours.`,
    promises: `${base}\nTu es l’agent responsable des promesses. Liste en Markdown les promesses fortes classées par priorité: promesses émotionnelles, rationnelles, preuves à prévoir et garde-fous juridiques.`,
    components: `${base}\nTu es l’agent responsable des composants. Définis en Markdown les composants du message et de l’offre: hook, problème, solution, bénéfices, preuves, offre, CTA et réponses aux objections.`,
    variants: `${base}\nTu es l’agent responsable de l’assemblage des variantes de messages et des offres. Génère 3 variantes complètes en Markdown, chacune avec: message, offre, CTA et angle. Indique la variante recommandée.`,
    ads: `${base}\nTu es l’agent responsable de la rédaction des publicités. Rédige des publicités prêtes à diffuser en Markdown: 2 versions Facebook/Instagram et 1 version Google, avec titre, texte, CTA et appel à l’action.`,
    production_doc: `${base}\nTu es l’agent responsable de la rédaction du document de production publicitaire. Produis un document en Markdown: objectif, audience, messages retenus, scripts, visuels à produire, formats, checklist de validation et planning.`,
    images: `${base}\nTu es l’agent responsable de la génération des images. Propose exactement 3 concepts d’images publicitaires. Réponds UNIQUEMENT avec un JSON valide de la forme:
{"concepts":[{"name":"...","objective":"...","components_in_image":["..."],"image_prompt":"..."}]}
Pour chaque concept, le image_prompt doit décrire une image publicitaire complète qui contient VISUELLEMENT les composants suivants: nom de la compagnie, service/offre, couleur principale, couleur secondaire, typographies, CTA, et le logo si fourni. Les composants doivent apparaître DANS l’image, pas seulement dans le texte de réponse.`,
    final_assembly: `${base}\nTu es l’agent responsable de l’assemblage final. Assemble le livrable final prêt à exécuter en Markdown: résumé, offre retenue, messages, publicités, plan de diffusion, assets à produire et checklist de validation humaine.`,
  };

  return byStep[stepKey] || `${base}\nProduis le livrable de cette étape en Markdown structuré.`;
}

function stripCodeFences(text: string) {
  return text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
}

function escapeXml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncate(value: string, max: number) {
  const clean = String(value || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

async function callClaude(prompt: string) {
  const key = process.env.CLAUDE_API_KEY;
  if (!key) throw new Error('CLAUDE_API_KEY manquante');

  const model = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 3000,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 400);
    throw new Error(`Claude API ${res.status}: ${detail}`);
  }

  const json = await res.json();
  const text = (json?.content || [])
    .filter((part: any) => part?.type === 'text')
    .map((part: any) => String(part.text || ''))
    .join('\n')
    .trim();

  if (!text) throw new Error('Claude n’a renvoyé aucun texte');
  return text;
}

function demoStepContent(
  stepKey: string,
  request: { companyName: string; service: string; region: string; extraContext?: string | null },
  previous: PreviousStep[],
) {
  const previousSection = previous
    .filter((p) => p.content)
    .map((p) => `### ${p.title}\n${p.content}`)
    .join('\n\n');

  const head = `# ${WORKFLOW_STEPS.find((s) => s.key === stepKey)?.title || stepKey}\n\nClient: **${request.companyName}** — ${request.service} — ${request.region}\n`;

  const bodies: Record<string, string> = {
    profile: `## Audience cible\n- Décideurs et clients potentiels de ${request.region} intéressés par ${request.service}.\n\n## Douleurs\n- Manque de visibilité, difficulté à choisir un prestataire fiable.\n- Offre peu claire, peur de perdre du temps ou du budget.\n\n## Désirs\n- Une solution claire, rapide et avec des preuves concrètes.\n\n## Objections\n- Prix, délai, fiabilité, garantie de résultat.\n\n## Références d’étude de marché (Canada)\n- **Reddit (marché canadien)** : explorer des communautés pertinentes (ex. r/Canada, r/PersonalFinanceCanada, r/smallbusiness, sous-reddits locaux selon ${request.region}) pour repérer les questions récurrentes, frustrations, mots utilisés par les clients et critères de choix.\n- **Facebook Ads / Meta Ads Library (marché canadien)** : analyser les annonces actives ciblant le Canada dans la catégorie ${request.service} pour identifier les hooks, promesses, offres, CTA, formats et angles créatifs les plus utilisés.\n\n## Concurrence locale\n- À cartographier sur ${request.region} (Google Maps, réseaux sociaux, annuaires, annonces Facebook Ads).\n\n## Opportunités & angles de communication\n- Confiance, proximité, résultat mesurable, accompagnement personnalisé.\n- S’appuyer sur les insights Reddit (langage client) et les patterns Facebook Ads (offres/CTA performants) pour différencier le message.`,
    strategy: `## Positionnement\n${request.companyName}, ${request.service} accessible et fiable à ${request.region}.\n\n## Promesse centrale\n« Obtenez ${request.service} sans perdre de temps, avec un accompagnement clair et des résultats mesurables. »\n\n## Canaux prioritaires\n- Google Business Profile + Search\n- Facebook / Instagram\n- Bouche-à-oreille et partenariats locaux\n\n## Plan 30 jours\n1. Structurer la page de offre et les preuves.\n2. Lancer 3 créations tests.\n3. Mesurer, ajuster, relancer les meilleures variantes.`,
    promises: `## Promesses prioritaires\n1. **Réactivité** — réponse et prise en charge rapides.\n2. **Clarté** — étapes et livrables expliqués simplement.\n3. **Résultat** — objectifs définis dès le départ et suivis.\n\n## Preuves à prévoir\n- Témoignages clients, avant/après, chiffres, garanties.\n\n## Garde-fous\n- Éviter les promesses de résultat garanti sans preuve.\n- Toujours valider les affirmations juridiques.`,
    components: `## Hook\n« Vous cherchez ${request.service} à ${request.region} ? »\n\n## Problème\nPerdre du temps avec des solutions peu fiables ou mal expliquées.\n\n## Solution\n${request.companyName} accompagne le client de A à Z avec une méthode claire.\n\n## Bénéfices\n- Gain de temps\n- Sérénité\n- Résultats suivis\n\n## Preuves\n- Avis clients, exemples de réalisations, garanties.\n\n## Offre\n${request.service} — ${request.region}. Sur devis / sur rendez-vous.\n\n## CTA\n« Demandez votre devis gratuit » / « Contactez-nous maintenant ».`,
    variants: `## Variante 1 — Confiance\n**Message:** ${request.companyName}, ${request.service} à ${request.region} avec un accompagnement clair et des preuves concrètes.\n**Offre:** Premier échange + devis personnalisé.\n**CTA:** Demander mon devis.\n\n## Variante 2 — Rapidité\n**Message:** Besoin de ${request.service} rapidement à ${request.region} ? Une équipe réactive et structurée.\n**Offre:** Réponse sous 24h, planning clair.\n**CTA:** Être rappelé.\n\n## Variante 3 — Proximité\n**Message:** Une solution locale, humaine et fiable pour ${request.service}.\n**Offre:** Rendez-vous de découverte gratuit.\n**CTA:** Prendre rendez-vous.\n\n**Recommandation:** Variante 1, à tester contre la variante 2.`,
    ads: `## Facebook / Instagram — Version A\n**Titre:** ${request.service} à ${request.region} — faites le bon choix\n**Texte:** ${request.companyName} vous accompagne avec une méthode claire, des preuves concrètes et un suivi personnalisé. Demandez votre devis gratuit.\n**CTA:** En savoir plus\n\n## Facebook / Instagram — Version B\n**Titre:** Arrêtez de perdre du temps avec ${request.service}\n**Texte:** Une équipe réactive à ${request.region}, un processus simple et des résultats suivis. Parlons de votre besoin.\n**CTA:** Contactez-nous\n\n## Google\n**Titre:** ${request.companyName} — ${request.service} à ${request.region}\n**Description:** Devis gratuit, accompagnement personnalisé, preuves et suivi. Appelez maintenant.`,
    production_doc: `## Objectif\nGénérer des demandes qualifiées pour ${request.service} à ${request.region}.\n\n## Audience\nClients locaux avec un besoin immédiat ou à court terme.\n\n## Messages retenus\n- Accompagnement clair\n- Preuves concrètes\n- Réactivité\n\n## Visuels à produire\n- 3 images publicitaires avec nom, offre, couleurs, typo et CTA intégrés.\n- 1 version carrousel avant/après.\n\n## Formats\n- 1080x1080 (feed)\n- 1080x1350 (portrait)\n- 1200x628 (Google/display)\n\n## Checklist\n- [ ] Texte relu par un humain\n- [ ] Couleurs conformes au brand kit\n- [ ] Logo lisible\n- [ ] CTA correct\n- [ ] Mentions légales vérifiées`,
    images: `Mode démo : 3 concepts d’images avec composants intégrés ont été générés automatiquement. Modifiez le JSON si nécessaire puis relancez la génération après validation des étapes précédentes.`,
    final_assembly: `## Livrable final\n- **Offre retenue:** ${request.service} à ${request.region}, devis gratuit.\n- **Messages:** confiance, réactivité, proximité.\n- **Publicités:** versions A/B prêtes à diffuser.\n- **Visuels:** 3 images avec composants du brand kit intégrés.\n\n## Plan de diffusion\n1. Google Business Profile + Search.\n2. Facebook/Instagram sur 14 jours.\n3. Relance des meilleures variantes.\n\n## Validation humaine\nTout livrable doit être relu et validé avant diffusion.`,
  };

  return `${head}\n${bodies[stepKey] || 'Livrable généré en mode démo.'}\n\n${previousSection ? `\n---\n\n## Étapes précédentes\n${previousSection}\n` : ''}\n\n> Mode démo: connectez les clés API dans .env pour obtenir une génération réelle.`;
}

function fallbackConcepts(request: { companyName: string; service: string; region: string }) {
  return [
    {
      name: 'Confiance & proximité',
      objective: 'Rassurer et générer une prise de contact',
      components_in_image: [
        request.companyName,
        request.service,
        request.region,
        'Appelez maintenant',
      ],
      image_prompt: `Affiche publicitaire professionnelle pour ${request.companyName}, ${request.service} à ${request.region}. Intégrer visuellement le nom, le service, la ville, une CTA et les couleurs de la marque.`,
    },
    {
      name: 'Réactivité',
      objective: 'Mettre en avant la rapidité de réponse',
      components_in_image: [request.companyName, 'Réponse sous 24h', 'Devis gratuit'],
      image_prompt: `Visuel publicitaire moderne indiquant « Réponse sous 24h » et « Devis gratuit » pour ${request.companyName}. Le texte doit apparaître dans l’image.`,
    },
    {
      name: 'Offre locale',
      objective: 'Inciter à demander un devis',
      components_in_image: [request.companyName, request.service, 'Demandez votre devis'],
      image_prompt: `Affiche locale pour ${request.companyName} avec le service ${request.service}, et le CTA « Demandez votre devis » visible dans l’image.`,
    },
  ];
}

type Concept = { name: string; objective: string; components_in_image: string[]; image_prompt: string };

function parseConcepts(text: string, request: { companyName: string; service: string; region: string }): Concept[] {
  const cleaned = stripCodeFences(text);
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');

  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(cleaned.slice(start, end + 1));
      const list = Array.isArray(parsed?.concepts) ? parsed.concepts : Array.isArray(parsed) ? parsed : [];
      if (list.length) {
        return list.slice(0, 3).map((item: any, index: number) => ({
          name: String(item?.name || `Concept ${index + 1}`),
          objective: String(item?.objective || 'Objectif marketing'),
          components_in_image: Array.isArray(item?.components_in_image)
            ? item.components_in_image.map(String)
            : [request.companyName, request.service, 'CTA'],
          image_prompt: String(item?.image_prompt || item?.prompt || `${request.service} pour ${request.companyName}`),
        }));
      }
    } catch {
      // fall back below
    }
  }

  return fallbackConcepts(request);
}

async function localUploadToDataUrl(url?: string | null) {
  if (!url || !url.startsWith('/uploads/')) return null;
  const relative = url.replace(/^\/+/, '');
  const filePath = path.join(process.cwd(), 'public', relative);
  const resolved = path.resolve(filePath);
  const root = path.resolve(path.join(process.cwd(), 'public', 'uploads'));
  if (!resolved.startsWith(root)) return null;

  try {
    const bytes = await fs.readFile(resolved);
    const ext = path.extname(resolved).toLowerCase();
    const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
    return `data:${mime};base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
}

function imageParts(concept: Concept, request: {
  companyName: string;
  service: string;
  region: string;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  mainTypography?: string | null;
  secondaryTypography?: string | null;
}) {
  const primary = request.primaryColor || '#4F46E5';
  const secondary = request.secondaryColor || '#0F172A';
  return [
    request.companyName,
    request.service,
    request.region,
    `Couleur principale ${primary}`,
    `Couleur secondaire ${secondary}`,
    `Typographie principale ${request.mainTypography || 'sans-serif'}`,
    `Typographie secondaire ${request.secondaryTypography || 'sans-serif'}`,
    ...concept.components_in_image,
    'Le texte et le logo doivent être lisibles DANS l’image finale.',
  ]
    .filter(Boolean)
    .map((item) => truncate(item, 90));
}

function buildImagePrompt(
  concept: Concept,
  request: {
    companyName: string;
    service: string;
    region: string;
    primaryColor?: string | null;
    secondaryColor?: string | null;
    mainTypography?: string | null;
    secondaryTypography?: string | null;
  },
) {
  const components = imageParts(concept, request).join(' | ');
  return `${concept.image_prompt}\n\nIMPORTANT: l’image generated doit contenir et afficher visuellement ces composants: ${components}. Utilise une mise en page publicitaire propre, avec des zones de texte lisibles. N’ajoute pas de texte unrelated.`;
}

async function callGeminiImage(prompt: string, logoDataUrl: string | null) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY manquante');

  const model = process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image';
  const parts: any[] = [{ text: prompt }];
  if (logoDataUrl) {
    const match = /^data:([^;]+);base64,([\s\S]*)$/.exec(logoDataUrl);
    if (match) {
      parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
    }
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'], temperature: 0.7 },
      }),
    },
  );

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 400);
    throw new Error(`Gemini API ${res.status}: ${detail}`);
  }

  const json = await res.json();
  const partsOut = json?.candidates?.[0]?.content?.parts || [];
  for (const part of partsOut) {
    const inline = part?.inlineData || part?.inline_data;
    if (inline?.data) {
      return {
        base64: String(inline.data),
        mime: String(inline.mimeType || inline.mime_type || 'image/png'),
      };
    }
  }
  throw new Error('Gemini n’a renvoyé aucune image');
}

async function saveGeneratedFile(content: string | Buffer, ext: string) {
  const dir = path.join(process.cwd(), 'public', 'uploads', 'generated');
  await fs.mkdir(dir, { recursive: true });
  const name = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
  await fs.writeFile(path.join(dir, name), content as any, ext === 'svg' ? 'utf8' : undefined);
  return `/uploads/generated/${name}`;
}

function buildCompositeSvg(
  base64: { data: string; mime: string } | null,
  concept: Concept,
  request: {
    companyName: string;
    service: string;
    region: string;
    primaryColor?: string | null;
    secondaryColor?: string | null;
    mainTypography?: string | null;
    secondaryTypography?: string | null;
  },
  logoDataUrl: string | null,
) {
  const primary = request.primaryColor || '#4F46E5';
  const secondary = request.secondaryColor || '#0F172A';
  const comps = imageParts(concept, request);
  const lines = [
    truncate(`${request.companyName} — ${request.service}`, 60),
    truncate(concept.name, 60),
    truncate(`Offre: ${request.service} à ${request.region}`, 70),
    truncate(`CTA: ${concept.components_in_image.find((c) => /demande|contact|appel|devis|réserv/i.test(c)) || 'Demandez votre devis'}`, 70),
    truncate(`Couleurs: ${primary} / ${secondary}`, 70),
    truncate(`Typo: ${request.mainTypography || 'sans-serif'} / ${request.secondaryTypography || 'sans-serif'}`, 70),
    truncate(`Composants: ${comps.slice(7).join(' • ')}`, 110),
  ];

  const textNodes = lines
    .map(
      (line, index) =>
        `<text x="60" y="${470 + index * 27}" font-size="${index === 0 ? 30 : 20}" font-weight="${index === 0 ? 700 : 500}" fill="#ffffff">${escapeXml(line)}</text>`,
    )
    .join('');

  const background = base64
    ? `<image href="data:${escapeXml(base64.mime)};base64,${escapeXml(base64.data)}" x="0" y="0" width="1200" height="675" preserveAspectRatio="xMidYMid slice"/>`
    : `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${escapeXml(primary)}"/><stop offset="1" stop-color="${escapeXml(secondary)}"/></linearGradient></defs><rect width="1200" height="675" fill="url(#g)"/>`;

  const logo = logoDataUrl
    ? `<image href="${escapeXml(logoDataUrl)}" x="1030" y="30" width="140" height="90" preserveAspectRatio="xMidYMid meet"/>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">${background}<rect x="30" y="420" width="1140" height="220" rx="24" fill="${escapeXml(secondary)}" opacity="0.92"/>${logo}<rect x="45" y="435" width="10" height="190" rx="5" fill="${escapeXml(primary)}"/>${textNodes}</svg>`;
}

export async function generateStepArtifacts(
  stepKey: string,
  request: {
    companyName: string;
    service: string;
    region: string;
    extraContext?: string | null;
    mainTypography?: string | null;
    secondaryTypography?: string | null;
    primaryColor?: string | null;
    secondaryColor?: string | null;
    logoPath?: string | null;
  },
  previous: PreviousStep[],
): Promise<StepArtifacts> {
  const prompt = buildStepPrompt(stepKey, request, previous);
  let rawText: string;
  let apiError: string | undefined;

  if (process.env.CLAUDE_API_KEY) {
    try {
      rawText = await callClaude(prompt);
    } catch (error: any) {
      apiError = error?.message || 'Erreur Claude inconnue';
      rawText = demoStepContent(stepKey, request, previous);
    }
  } else {
    rawText = demoStepContent(stepKey, request, previous);
  }

  if (stepKey !== 'images') {
    return {
      content: apiError ? `${rawText}\n\n> ⚠️ Génération réelle indisponible (${truncate(apiError, 180)}). Contenu de secours affiché.` : rawText,
    };
  }

  const concepts = parseConcepts(rawText, request);
  const logoDataUrl = await localUploadToDataUrl(request.logoPath);
  const images: GeneratedImage[] = [];

  for (const concept of concepts) {
    const finalPrompt = buildImagePrompt(concept, request);
    let base64: { data: string; mime: string } | null = null;
    let provider: 'gemini' | 'demo' = 'demo';
    let imageError: string | undefined;

    if (process.env.GEMINI_API_KEY) {
      try {
        const generated = await callGeminiImage(finalPrompt, logoDataUrl);
        base64 = { data: generated.base64, mime: generated.mime };
        provider = 'gemini';
      } catch (error: any) {
        imageError = error?.message || 'Erreur Gemini inconnue';
      }
    }

    const svg = buildCompositeSvg(base64, concept, request, logoDataUrl);
    const url = await saveGeneratedFile(svg, 'svg');
    images.push({
      name: concept.name,
      objective: concept.objective,
      components: imageParts(concept, request),
      prompt: finalPrompt,
      url,
      provider,
    });
    if (imageError) {
      images[images.length - 1].objective = `${concept.objective} — secours (${truncate(imageError, 120)})`;
    }
  }

  const content = apiError
    ? `${rawText}\n\n> ⚠️ Concepts de secours (${truncate(apiError, 180)}).`
    : rawText;

  return { content, images };
}
