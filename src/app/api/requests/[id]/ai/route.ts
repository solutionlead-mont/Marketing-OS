import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { toAiContext } from '@/lib/request-context';

type Ctx = { params: Promise<{ id: string }> };

function buildPrompt(input: {
  companyName: string;
  service: string;
  region: string;
  extraContext?: string | null;
  mainTypography?: string | null;
  secondaryTypography?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
}) {
  return `Tu es un expert marketing. Génère un plan marketing structuré en JSON avec les clés: resume, cible, positionnement, messages_cles, idees_contenu (liste), canaux_recommandes (liste), prochaines_actions (liste).
Client:
- Compagnie: ${input.companyName}
- Service: ${input.service}
- Région: ${input.region}
- Contexte: ${input.extraContext || 'N/A'}
Brand kit:
- Typographie principale: ${input.mainTypography || 'N/A'}
- Typographie secondaire: ${input.secondaryTypography || 'N/A'}
- Couleur principale: ${input.primaryColor || 'N/A'}
- Couleur secondaire: ${input.secondaryColor || 'N/A'}
Réponds uniquement en JSON valide.`;
}

async function runAI(prompt: string) {
  const key = process.env.AI_API_KEY;
  const model = process.env.AI_MODEL || 'gpt-4o-mini';
  if (!key) {
    return {
      resume: "Mode démo (AI_API_KEY manquant) : analyse basée sur les informations fournies.",
      cible: "À préciser selon la région et le service.",
      positionnement: "Mettre en avant la valeur du service et la confiance.",
      messages_cles: ["Service fiable", "Accompagnement personnalisé", "Résultats concrets"],
      idees_contenu: ["Post de présentation", "Témoignage client", "Offre promotionnelle locale"],
      canaux_recommandes: ["Facebook", "Instagram", "Google Business Profile"],
      prochaines_actions: ["Valider le brief", "Produire 5 visuels", "Lancer une campagne test 2 semaines"],
      _demo: true,
    };
  }
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      temperature: 0.4,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'Tu produis des livrables marketing structurés et actionnables.' },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`AI API error: ${res.status} ${t.slice(0, 300)}`);
  }
  const json = await res.json();
  const content = json.choices?.[0]?.message?.content || '{}';
  try { return JSON.parse(content); } catch { return { raw: content }; }
}

export async function POST(_req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;
  const request = await prisma.request.findUnique({
    where: { id },
    include: { services: { orderBy: { order: 'asc' } } },
  });
  if (!request) return NextResponse.json({ error: 'Introuvable' }, { status: 404 });

  const run = await prisma.aiRun.create({
    data: { requestId: id, agentType: 'brief+content', status: 'RUNNING', input: request as any, createdById: session.id },
  });
  await prisma.request.update({ where: { id }, data: { status: 'EN_COURS' } });
  try {
    const output = await runAI(buildPrompt(toAiContext(request)));
    await prisma.aiRun.update({ where: { id: run.id }, data: { status: 'DONE', output: output as any } });
    await prisma.request.update({ where: { id }, data: { status: 'TRAITE', aiLastResult: output as any } });
    return NextResponse.json({ ok: true, output });
  } catch (e: any) {
    await prisma.aiRun.update({ where: { id: run.id }, data: { status: 'ERROR', error: e?.message || 'Erreur IA' } });
    return NextResponse.json({ error: e?.message || 'Erreur IA' }, { status: 500 });
  }
}
