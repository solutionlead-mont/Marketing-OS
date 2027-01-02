// Étape « PRODUCTION » : assemble les publicités finies à partir des étapes Rédactions,
// Images et Captures. Aucun appel IA : ce qui est affiché est toujours la version à jour.

import { prisma } from '@/lib/prisma';
import { listElements, type StructuredElement } from '@/lib/elements';
import { loadImageStudy, type ValidatedAd } from '@/lib/image-study';
import { composeAdVisual, publicText, type AdVisualFormat } from '@/lib/ad-visual';

export type ProductionText = {
  /** Texte destiné au client, sans les notes internes. */
  texte: string;
  /** Notes internes retirées du texte : à confirmer avant de publier. */
  notes: string[];
  /** true : une information manque au milieu d'une phrase, le texte n'est pas publiable tel quel. */
  incomplet: boolean;
};

export type ProductionVisual = { elementId: string; stableId: string; carte: string; photo: string; version: string; valide: boolean };

export type ProductionAd = {
  numero: string;
  angle: string;
  format: string;
  langue: string;
  priorite: string;
  hook: string;
  textePrincipal: ProductionText;
  titre: string;
  description: string;
  bouton: string;
  destination: string;
  visuels: ProductionVisual[];
};

export type ProductionData = {
  companyName: string;
  logoPath: string | null;
  ads: ProductionAd[];
  aConfirmer: string[];
};

const BUTTONS_EN: Record<string, string> = {
  'en savoir plus': 'Learn more',
  'obtenir un devis': 'Get quote',
  "s'inscrire": 'Sign up',
  'réserver': 'Book now',
  'envoyer un message': 'Send message',
};

// Mot qui attend une suite : « within [À COMPLÉTER : délai] » ne peut pas être simplement retiré.
const EXPECTS_VALUE = /(?:^|\s)(?:a|an|the|at|by|in|on|for|from|of|to|with|within|under|over|about|is|are|le|la|les|un|une|des|du|de|d['’]|à|au|aux|en|dès|par|pour|sous|sur|dans|avec|avant|est|sont)\s*$|[:$€=]\s*$/i;

/** Sépare le texte public des notes internes entre crochets, en gardant les paragraphes. */
export function splitInternalNotes(value: unknown): ProductionText {
  const source = String(value ?? '').replace(/\r\n/g, '\n');
  const notes: string[] = [];
  let incomplet = false;
  const texte = source
    .replace(/\[([^\]]*)\]/g, (marker, inner: string, offset: number) => {
      if (/à\s*(?:compléter|confirmer)/i.test(inner)) {
        const note = inner.replace(/^\s*à\s*(?:compléter|confirmer)\s*:?\s*/i, '').trim();
        if (note) notes.push(note);
        if (EXPECTS_VALUE.test(source.slice(0, offset).split('\n').pop() || '')) {
          incomplet = true;
          return marker;
        }
      }
      return '';
    })
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([.,\n])/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { texte, notes: [...new Set(notes)], incomplet };
}

/** Titre ou description recommandé, sinon le premier proposé. */
function recommended(list: unknown): string {
  const items = (Array.isArray(list) ? list : []).filter((v): v is Record<string, unknown> => !!v && typeof v === 'object');
  return publicText((items.find((v) => v.recommande === true) || items[0])?.texte);
}

function buttonLabel(value: unknown, langue: string): string {
  const label = publicText(value) || 'En savoir plus';
  return /anglais/i.test(langue) ? BUTTONS_EN[label.toLowerCase().replace('’', "'")] || label : label;
}

/** Images retenues : celles validées une par une, sinon la première (ou une par carte de carrousel). */
function pickVisuals(ad: ValidatedAd, elements: StructuredElement[]): StructuredElement[] {
  const all = elements.filter((e) => e.data.publiciteAssociee === ad.numero && e.data.imagePrincipale);
  const kept: StructuredElement[] = [];
  for (const card of [...new Set(all.map((e) => String(e.data.carteCarrousel || '')))].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }))) {
    const list = all.filter((e) => String(e.data.carteCarrousel || '') === card);
    const validated = list.filter((e) => e.data.statutImage === 'Validé');
    kept.push(...(validated.length ? validated : [list.find((e) => e.data.statutImage !== 'À corriger') || list[0]]));
  }
  return kept;
}

async function loadSources(requestId: string) {
  const [{ ads, elements }, captures, request] = await Promise.all([
    loadImageStudy(requestId),
    listElements(requestId, 'captures'),
    prisma.request.findUnique({ where: { id: requestId } }),
  ]);
  return { ads, elements, captures, request };
}

type Sources = Awaited<ReturnType<typeof loadSources>>;

function assemble({ ads, elements, captures, request }: Sources): ProductionData {
  const usedCaptures = new Set<string>();
  const list = ads.map((ad): ProductionAd => {
    const d = ad.data;
    const langue = String(d.langue || '');
    const capture = captures.find((c) => c.stableId === d.captureCible);
    if (capture) usedCaptures.add(capture.stableId);
    return {
      numero: ad.numero,
      angle: publicText(d.angle),
      format: ad.format,
      langue,
      priorite: publicText(d.priorite),
      hook: publicText(ad.hookTexte),
      textePrincipal: splitInternalNotes(d.textePrincipal),
      titre: recommended(d.titres),
      description: recommended(d.descriptions),
      bouton: buttonLabel(d.boutonMeta, langue),
      destination: capture ? `${publicText(capture.data.type)} ${publicText(capture.data.codeArchitecture || capture.stableId)}`.trim() : '',
      visuels: pickVisuals(ad, elements).map((e) => ({
        elementId: e.id,
        stableId: e.stableId,
        carte: String(e.data.carteCarrousel || ''),
        photo: String(e.data.imagePrincipale),
        version: `${ad.signature}-${e.data.imagePrincipale}`,
        valide: e.data.statutImage === 'Validé',
      })),
    };
  });
  const aConfirmer = captures
    .filter((c) => usedCaptures.has(c.stableId))
    .flatMap((c) => (Array.isArray(c.data.aConfirmer) ? c.data.aConfirmer.map(String) : []));
  return {
    companyName: request?.companyName || '',
    logoPath: request?.logoPath || null,
    // Les publicités à lancer d'abord, la réserve ensuite.
    ads: list.sort((a, b) => Number(/réserve/i.test(a.priorite)) - Number(/réserve/i.test(b.priorite))),
    aConfirmer: [...new Set(aConfirmer)],
  };
}

export async function loadProduction(requestId: string): Promise<ProductionData> {
  return assemble(await loadSources(requestId));
}

/* ---------- Pack à télécharger ---------- */

const PACK_FORMATS: { key: AdVisualFormat; name: string }[] = [
  { key: 'carree', name: 'carre-1x1' },
  { key: 'portrait', name: 'portrait-4x5' },
  { key: 'verticale', name: 'story-9x16' },
];

const safeName = (value: string) =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'publicites';

function adTextFile(ad: ProductionAd): string {
  const t = ad.textePrincipal;
  return [
    ...(t.incomplet ? ['!!! TEXTE INCOMPLET : remplacez les passages entre crochets avant de publier.', ''] : []),
    'TEXTE PRINCIPAL', t.texte, '',
    'TITRE', ad.titre, '',
    'DESCRIPTION', ad.description, '',
    'BOUTON', ad.bouton, '',
    'DESTINATION', ad.destination,
    ...(t.notes.length ? ['', 'À CONFIRMER AVANT DE PUBLIER (ne pas copier)', ...t.notes.map((n) => `- ${n}`)] : []),
  ].join('\r\n').replace(/\r?\n/g, '\r\n');
}

export async function buildProductionPack(requestId: string): Promise<{ filename: string; zip: Buffer }> {
  const sources = await loadSources(requestId);
  const { request, elements, ads } = sources;
  const data = assemble(sources);
  if (!request || !data.ads.length) throw new Error('Aucune publicité à exporter.');

  const files: { name: string; data: Buffer }[] = [];
  for (const item of data.ads) {
    const folder = safeName(item.numero);
    files.push({ name: `${folder}/textes.txt`, data: Buffer.from(`\ufeff${adTextFile(item)}`, 'utf8') });
    const ad = ads.find((a) => a.numero === item.numero)!;
    for (const visual of item.visuels) {
      const element = elements.find((e) => e.id === visual.elementId)!;
      for (const { key, name } of PACK_FORMATS) {
        const variants = element.data[key];
        const own = Array.isArray(variants) ? String((variants[0] as Record<string, unknown>)?.url || '') : '';
        const png = await composeAdVisual({
          format: key, photoUrl: own || visual.photo,
          hook: ad.hookTexte, body: ad.bodyTexte, cta: ad.ctaTexte,
          companyName: request.companyName, logoUrl: request.logoPath,
          primaryColor: request.primaryColor, secondaryColor: request.secondaryColor,
          mainTypography: request.mainTypography, secondaryTypography: request.secondaryTypography,
        });
        files.push({ name: `${folder}/${folder}_${visual.stableId}_${name}.png`, data: png });
      }
    }
  }
  return { filename: `${safeName(request.companyName)}_publicites.zip`, zip: createZip(files) };
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** ZIP sans compression : les PNG sont déjà compressés. */
function createZip(files: { name: string; data: Buffer }[]): Buffer {
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const body: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8');
    // Champs communs à l'en-tête local et au répertoire central.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x0800, 2); // noms en UTF-8
    common.writeUInt16LE(time, 6);
    common.writeUInt16LE(date, 8);
    common.writeUInt32LE(crc32(file.data), 10);
    common.writeUInt32LE(file.data.length, 14);
    common.writeUInt32LE(file.data.length, 18);
    common.writeUInt16LE(name.length, 22);
    body.push(Buffer.from('PK\x03\x04', 'latin1'), common, name, file.data);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    directory.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, tail, name);
    offset += 30 + name.length + file.data.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...body, central, end]);
}
