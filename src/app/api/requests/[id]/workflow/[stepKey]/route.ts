import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { buildStepPrompt, generateStepArtifacts, GeneratedImage } from '@/lib/ai';
import { toAiContext } from '@/lib/request-context';
import { WORKFLOW_STEPS } from '@/lib/workflow';
import { cascadeInvalidation, createStepVersion } from '@/lib/versions';
import { StructuredElement, StructuredStepKey, createDefaultCaptureSpaces, createDefaultOfferSpaces, generateStructuredStep, isStructuredStep, listElements, renderElementsMarkdown } from '@/lib/elements';
import { generateOffresStep, persistGeneratedOffres } from '@/lib/offres';
import { loadOfferStudy } from '@/lib/offer-study';
import { offreControleMessage, offreControleValide, renderOffresDocument } from '@/lib/offer-document';
import { captureControleValide, loadCaptureStudy, runCapturesGeneration } from '@/lib/capture-study';
import { runImagesGeneration } from '@/lib/image-study';
import { loadRedactionStudy, redactionControleMessage, redactionControleValide, runRedactionsGeneration } from '@/lib/redaction-study';

type Ctx = { params: Promise<{ id: string; stepKey: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });

  const { id, stepKey } = await params;
  const body = await req.json().catch(() => null);
  const content = typeof body?.content === 'string' ? body.content : undefined;
  const humanNotes = typeof body?.humanNotes === 'string' ? body.humanNotes : undefined;
  const imagesJson = typeof body?.imagesJson === 'string' ? body.imagesJson : undefined;
  const elementsJson = typeof body?.elementsJson === 'string' ? body.elementsJson : undefined;
  const imageUrl = typeof body?.imageUrl === 'string' ? body.imageUrl : undefined;
  const validate = body?.validate === true;
  const versionSource = body?.source === 'auto' ? 'auto' : 'manual';

  const step = await prisma.workflowStep.findUnique({
    where: { requestId_stepKey: { requestId: id, stepKey } },
  });
  if (!step) return NextResponse.json({ error: 'Étape introuvable' }, { status: 404 });

  const data: any = {};
  if (content !== undefined) data.content = content;
  if (humanNotes !== undefined) data.humanNotes = humanNotes;
  if (imagesJson !== undefined) data.imagesJson = imagesJson;
  if (elementsJson !== undefined) data.elementsJson = elementsJson;
  if (imageUrl !== undefined) data.imageUrl = imageUrl;

  if (validate) {
    if (stepKey === 'offres') {
      const { state } = await loadOfferStudy(id);
      if (!offreControleValide(state.controleFinal)) {
        return NextResponse.json(
          { error: offreControleMessage(state.controleFinal) },
          { status: 400 },
        );
      }
    }
    if (stepKey === 'captures') {
      const { state } = await loadCaptureStudy(id);
      if (!captureControleValide(state.controleFinal)) {
        return NextResponse.json(
          { error: 'Validation bloquée : les 10 questions du contrôle final des captures doivent répondre OUI.' },
          { status: 400 },
        );
      }
    }
    if (stepKey === 'redactions') {
      const { state } = await loadRedactionStudy(id);
      if (!redactionControleValide(state.controleFinal)) {
        return NextResponse.json({ error: redactionControleMessage(state.controleFinal) }, { status: 400 });
      }
    }
    data.status = 'VALIDATED';
    data.validatedAt = new Date();
  } else if (content !== undefined && step.status === 'PENDING') {
    data.status = 'GENERATED';
  }

  const updated = await prisma.workflowStep.update({ where: { id: step.id }, data });

  if (validate && stepKey === 'production') {
    await prisma.request.update({ where: { id }, data: { status: 'TRAITE' } });
  }

  // Chaque sauvegarde qui modifie le contenu crée une version de l'étape.
  const contentChanged =
    (content !== undefined && content !== step.content) ||
    (humanNotes !== undefined && humanNotes !== step.humanNotes) ||
    (imagesJson !== undefined && imagesJson !== step.imagesJson) ||
    (elementsJson !== undefined && elementsJson !== step.elementsJson);

  let invalidated: { stepKey: string; title: string; stepOrder: number }[] = [];
  if (contentChanged) {
    const studyJson =
      stepKey === 'offres'
        ? JSON.stringify((await loadOfferStudy(id)).state)
        : stepKey === 'captures'
          ? JSON.stringify((await loadCaptureStudy(id)).state)
          : stepKey === 'redactions'
            ? JSON.stringify((await loadRedactionStudy(id)).state)
            : undefined;
    await createStepVersion(id, stepKey, { ...updated, studyJson }, validate ? 'manual' : versionSource, session.id);

    // Une étape validée est modifiée → les étapes suivantes validées repassent
    // au statut « À valider » (GENERATED). L'humain peut ignorer l'avertissement.
    if (!validate && step.status === 'VALIDATED') {
      invalidated = await cascadeInvalidation(id, step.stepOrder);
    }
  }

  return NextResponse.json({ step: updated, invalidated });
}

export async function POST(_req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });

  const { id, stepKey } = await params;
  const def = WORKFLOW_STEPS.find((s) => s.key === stepKey);
  if (!def) return NextResponse.json({ error: 'Étape inconnue' }, { status: 404 });

  const request = await prisma.request.findUnique({
    where: { id },
    include: { services: { orderBy: { order: 'asc' } } },
  });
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

  // Les avatars définis à l'étape 1 sont injectés dans le contexte des étapes suivantes.
  const avatarElements = await listElements(id, 'profile');
  if (avatarElements.length) {
    previous.push({
      title: 'Avatars à cibler (issue de l’étude de marché)',
      content: renderElementsMarkdown('profile', avatarElements),
    });
  }

  const prompt = buildStepPrompt(stepKey, toAiContext(request), previous);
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
    const structured = isStructuredStep(stepKey);
    let dataElementsJson: string | undefined;
    let artifacts: { content: string; images?: GeneratedImage[]; elements?: StructuredElement[]; apiError?: string; warning?: string };

    // OFFRES : protocole « Architecte des offres » — étude concurrentielle,
    // contrôle final et protection des champs modifiés à la main.
    if (stepKey === 'offres') {
      const { state } = await loadOfferStudy(id);
      const existing = await listElements(id, 'offres');
      artifacts = await generateOffresStep(
        { ...toAiContext(request), services: request.services },
        previous,
        avatarElements,
        state,
        existing,
      );
      const saved = await persistGeneratedOffres(id, artifacts.elements || [], session.id);
      const updated = await prisma.workflowStep.update({
        where: { requestId_stepKey: { requestId: id, stepKey } },
        data: { content: saved.content, status: 'GENERATED', humanNotes: null },
      });
      const current = allSteps.find((s) => s.stepKey === stepKey);
      const invalidated = current?.status === 'VALIDATED' ? await cascadeInvalidation(id, current.stepOrder) : [];
      await prisma.aiRun.update({
        where: { id: aiRun.id },
        data: { status: 'DONE', output: artifacts.apiError ? `${saved.content}\n\n> ⚠️ ${artifacts.apiError}` : saved.content },
      });
      return NextResponse.json({ step: updated, invalidated, warning: artifacts.warning, apiError: artifacts.apiError });
    }

    // CAPTURES : génère uniquement les architectures manquantes, sans relancer
    // les architectures existantes ni écraser les champs modifiés à la main.
    if (stepKey === 'captures') {
      const result = await runCapturesGeneration(id, session.id, 'initial', {});
      const updated = await prisma.workflowStep.update({
        where: { requestId_stepKey: { requestId: id, stepKey } },
        data: { humanNotes: null },
      });
      await prisma.aiRun.update({
        where: { id: aiRun.id },
        data: { status: 'DONE', output: JSON.stringify(result) },
      });
      return NextResponse.json({
        step: updated,
        invalidated: result.invalidated || [],
        warning: result.warning,
        apiError: result.apiError,
        skipped: result.skipped,
        createdCount: result.createdCount,
      });
    }

    // RÉDACTIONS : protocole « Architecte publicitaire » — génération par couple
    // avatar + offre + capture, créative séparée H/B/C, contrôle final 10 questions.
    if (stepKey === 'redactions') {
      const result = await runRedactionsGeneration(id, session.id, 'initial', {});
      const updated = await prisma.workflowStep.update({
        where: { requestId_stepKey: { requestId: id, stepKey } },
        data: { humanNotes: null },
      });
      await prisma.aiRun.update({
        where: { id: aiRun.id },
        data: { status: 'DONE', output: JSON.stringify(result) },
      });
      return NextResponse.json({
        step: updated,
        invalidated: result.invalidated || [],
        warning: result.warning,
        apiError: result.apiError,
        skipped: result.skipped,
        createdCount: result.createdCount,
      });
    }

    // IMAGES : photos sans texte ; accroche, bouton et logo sont ajoutés en calques (ad-visual).
    if (stepKey === 'images') {
      const result = await runImagesGeneration(id, session.id, 'initial', {});
      const updated = await prisma.workflowStep.update({
        where: { requestId_stepKey: { requestId: id, stepKey } },
        data: { humanNotes: null },
      });
      await prisma.aiRun.update({
        where: { id: aiRun.id },
        data: { status: 'DONE', output: JSON.stringify(result) },
      });
      return NextResponse.json({
        step: updated,
        invalidated: result.invalidated || [],
        warning: result.warning || result.message,
        apiError: result.apiError,
        skipped: result.skipped,
        createdCount: result.createdCount,
      });
    }

    artifacts = structured
      ? await generateStructuredStep(stepKey as StructuredStepKey, toAiContext(request), previous)
      : await generateStepArtifacts(stepKey, toAiContext(request), previous);

    // Étapes structurées : les éléments sont la source de vérité.
    if (structured) {
      if (artifacts.elements?.length) {
        // Remplacement (IDs stables conservés par index : traçabilité pub → offre/capture).
        const existing = await prisma.workflowElement.findMany({
          where: { requestId: id, stepKey },
          orderBy: { order: 'asc' },
        });
        const elements = artifacts.elements.map((el, i) => ({ ...el, stableId: existing[i]?.stableId || el.stableId }));
        await prisma.workflowElement.deleteMany({ where: { requestId: id, stepKey } });
        await prisma.workflowElement.createMany({
          data: elements.map((el, i) => ({
            requestId: id,
            stepKey,
            stableId: el.stableId,
            order: i,
            data: JSON.stringify(el.data),
            status: 'A_VALIDER', // édition agent → À valider par défaut
            source: 'agent',
          })),
        });
      } else if (stepKey === 'captures') {
        // CAPTURES : une architecture par offre même si l'IA n'a rien renvoyé.
        await createDefaultCaptureSpaces(id);
      }

      // Contenu dérivé des éléments (IDs finaux, champs visibles seulement).
      const els = await listElements(id, stepKey as StructuredStepKey);
      if (els.length) {
        artifacts.content = renderElementsMarkdown(stepKey as StructuredStepKey, els);
        // Instantané des éléments pour une restauration fidèle de la version.
        dataElementsJson = JSON.stringify(
          els.map((el) => ({
            stableId: el.stableId,
            order: el.order,
            data: el.data,
            status: el.status,
            source: el.source,
            previousData: el.previousData,
          })),
        );
      }
    }

    const data: any = {
      content: artifacts.content,
      status: 'GENERATED',
      humanNotes: null,
    };
    if (dataElementsJson) data.elementsJson = dataElementsJson;

    if (stepKey === 'images' && artifacts.images?.length) {
      data.imagesJson = JSON.stringify(artifacts.images);
      data.imageUrl = artifacts.images[0].url;
    }

    const updated = await prisma.workflowStep.update({
      where: { requestId_stepKey: { requestId: id, stepKey } },
      data,
    });

    // La génération crée une version ; régénérer une étape validée invalide la suite.
    await createStepVersion(id, stepKey, updated, 'generate', session.id);
    const currentStep = allSteps.find((s) => s.stepKey === stepKey);
    const invalidated =
      currentStep?.status === 'VALIDATED'
        ? await cascadeInvalidation(id, currentStep.stepOrder)
        : [];

    await prisma.aiRun.update({
      where: { id: aiRun.id },
      data: {
        status: 'DONE',
        output: artifacts.apiError
          ? `${artifacts.content}\n\n> ⚠️ ${artifacts.apiError}`
          : artifacts.content,
      },
    });

    return NextResponse.json({ step: updated, invalidated, warning: artifacts.warning, apiError: artifacts.apiError });
  } catch (error: any) {
    await prisma.aiRun.update({
      where: { id: aiRun.id },
      data: { status: 'ERROR', error: error?.message || 'Erreur IA' },
    });
    return NextResponse.json({ error: error?.message || 'Erreur IA' }, { status: 500 });
  }
}
