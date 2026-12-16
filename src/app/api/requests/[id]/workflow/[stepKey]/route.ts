import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { buildStepPrompt, generateStepArtifacts } from '@/lib/ai';
import { WORKFLOW_STEPS } from '@/lib/workflow';

type Ctx = { params: Promise<{ id: string; stepKey: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });

  const { id, stepKey } = await params;
  const body = await req.json().catch(() => null);
  const content = typeof body?.content === 'string' ? body.content : undefined;
  const humanNotes = typeof body?.humanNotes === 'string' ? body.humanNotes : undefined;
  const imagesJson = typeof body?.imagesJson === 'string' ? body.imagesJson : undefined;
  const imageUrl = typeof body?.imageUrl === 'string' ? body.imageUrl : undefined;
  const validate = body?.validate === true;

  const step = await prisma.workflowStep.findUnique({
    where: { requestId_stepKey: { requestId: id, stepKey } },
  });
  if (!step) return NextResponse.json({ error: 'Étape introuvable' }, { status: 404 });

  const data: any = {};
  if (content !== undefined) data.content = content;
  if (humanNotes !== undefined) data.humanNotes = humanNotes;
  if (imagesJson !== undefined) data.imagesJson = imagesJson;
  if (imageUrl !== undefined) data.imageUrl = imageUrl;

  if (validate) {
    data.status = 'VALIDATED';
    data.validatedAt = new Date();
  } else if (content !== undefined && step.status === 'PENDING') {
    data.status = 'GENERATED';
  }

  const updated = await prisma.workflowStep.update({ where: { id: step.id }, data });

  if (validate && stepKey === 'final_assembly') {
    await prisma.request.update({ where: { id }, data: { status: 'TRAITE' } });
  }

  return NextResponse.json({ step: updated });
}

export async function POST(_req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });

  const { id, stepKey } = await params;
  const def = WORKFLOW_STEPS.find((s) => s.key === stepKey);
  if (!def) return NextResponse.json({ error: 'Étape inconnue' }, { status: 404 });

  const request = await prisma.request.findUnique({ where: { id } });
  if (!request) return NextResponse.json({ error: 'Introuvable' }, { status: 404 });

  const allSteps = await prisma.workflowStep.findMany({
    where: { requestId: id },
    orderBy: { stepOrder: 'asc' },
  });

  const blocked = allSteps.find((s) => s.stepOrder < def.order && s.status !== 'VALIDATED');
  if (blocked) {
    return NextResponse.json(
      { error: `Validez d’abord l’étape ${blocked.stepOrder} : ${blocked.title}` },
      { status: 400 },
    );
  }

  const previous = allSteps
    .filter((s) => s.stepOrder < def.order)
    .map((s) => ({ title: s.title, content: s.content }));

  const prompt = buildStepPrompt(stepKey, request, previous);
  const aiRun = await prisma.aiRun.create({
    data: {
      requestId: id,
      agentType: stepKey,
      status: 'RUNNING',
      input: prompt,
      createdById: session.id,
    },
  });

  try {
    const artifacts = await generateStepArtifacts(stepKey, request, previous);
    const data: any = {
      content: artifacts.content,
      status: 'GENERATED',
      humanNotes: null,
    };

    if (stepKey === 'images' && artifacts.images?.length) {
      data.imagesJson = JSON.stringify(artifacts.images);
      data.imageUrl = artifacts.images[0].url;
    }

    const updated = await prisma.workflowStep.update({
      where: { requestId_stepKey: { requestId: id, stepKey } },
      data,
    });

    await prisma.aiRun.update({
      where: { id: aiRun.id },
      data: { status: 'DONE', output: artifacts.content },
    });

    return NextResponse.json({ step: updated });
  } catch (error: any) {
    await prisma.aiRun.update({
      where: { id: aiRun.id },
      data: { status: 'ERROR', error: error?.message || 'Erreur IA' },
    });
    return NextResponse.json({ error: error?.message || 'Erreur IA' }, { status: 500 });
  }
}
