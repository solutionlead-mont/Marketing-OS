'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { WORKFLOW_STEPS } from '@/lib/workflow';

type StepStatus = 'PENDING' | 'GENERATED' | 'VALIDATED';

type Step = {
  id: string;
  stepKey: string;
  stepOrder: number;
  title: string;
  status: StepStatus;
  content: string | null;
  imageUrl: string | null;
  imagesJson: string | null;
  humanNotes: string | null;
  validatedAt: string | null;
};

type RequestItem = {
  id: string;
  companyName: string;
  service: string;
  region: string;
  status: 'NOUVEAU' | 'EN_COURS' | 'TRAITE';
  extraContext?: string | null;
  mainTypography?: string | null;
  secondaryTypography?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  logoPath?: string | null;
  extraDocPath?: string | null;
};

type GeneratedImage = {
  name: string;
  objective: string;
  components: string[];
  prompt: string;
  url: string;
  provider: 'gemini' | 'demo';
};

const statusLabel: Record<StepStatus, string> = {
  PENDING: 'En attente',
  GENERATED: 'À vérifier',
  VALIDATED: 'Validée',
};

const statusClass: Record<StepStatus, string> = {
  PENDING: 'bg-slate-100 text-slate-600 border-slate-200',
  GENERATED: 'bg-amber-50 text-amber-800 border-amber-200',
  VALIDATED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

function parseImages(json?: string | null): GeneratedImage[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function renderInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    return <span key={i}>{part}</span>;
  });
}

function MarkdownView({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let list: { type: 'ul' | 'ol'; items: string[] } | null = null;
  let key = 0;

  const flushList = () => {
    if (!list) return;
    if (list.type === 'ul') {
      blocks.push(
        <ul key={key++}>
          {list.items.map((item, i) => <li key={i}>{renderInline(item)}</li>)}
        </ul>,
      );
    } else {
      blocks.push(
        <ol key={key++}>
          {list.items.map((item, i) => <li key={i}>{renderInline(item)}</li>)}
        </ol>,
      );
    }
    list = null;
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      flushList();
      blocks.push(<hr key={key++} />);
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (heading) {
      flushList();
      const level = heading[1].length;
      const text = heading[2];
      if (level === 1) blocks.push(<h1 key={key++}>{renderInline(text)}</h1>);
      else if (level === 2) blocks.push(<h2 key={key++}>{renderInline(text)}</h2>);
      else blocks.push(<h3 key={key++}>{renderInline(text)}</h3>);
      continue;
    }
    const ul = /^[-*]\s+(.*)$/.exec(trimmed);
    if (ul) {
      if (!list || list.type !== 'ul') { flushList(); list = { type: 'ul', items: [] }; }
      list.items.push(ul[1]);
      continue;
    }
    const ol = /^\d+[.)]\s+(.*)$/.exec(trimmed);
    if (ol) {
      if (!list || list.type !== 'ol') { flushList(); list = { type: 'ol', items: [] }; }
      list.items.push(ol[1]);
      continue;
    }
    const quote = /^>\s?(.*)$/.exec(trimmed);
    if (quote) {
      flushList();
      blocks.push(<blockquote key={key++}>{renderInline(quote[1])}</blockquote>);
      continue;
    }
    flushList();
    blocks.push(<p key={key++}>{renderInline(trimmed)}</p>);
  }
  flushList();
  return <div className="content-prose">{blocks}</div>;
}

export default function RequestWorkflowClient({ id }: { id: string }) {
  const [request, setRequest] = useState<RequestItem | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [selected, setSelected] = useState(0);
  const [draftContent, setDraftContent] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'generate' | 'save' | 'validate' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(false);
  const autoKeyRef = useRef<string>('');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const syncDraft = useCallback((step: Step | undefined) => {
    setDraftContent(step?.content || '');
    setDraftNotes(step?.humanNotes || '');
  }, []);

  const load = useCallback(async (opts?: { selectIndex?: number }) => {
    if (!id) return;
    setLoading((prev) => prev && steps.length === 0 ? true : prev);
    setError('');
    const [reqRes, stepsRes] = await Promise.all([
      fetch(`/api/requests/${id}`),
      fetch(`/api/requests/${id}/workflow`),
    ]);
    const reqData = await reqRes.json().catch(() => ({}));
    const stepsData = await stepsRes.json().catch(() => ({}));
    if (!mountedRef.current) return;
    if (!reqRes.ok || !stepsRes.ok) {
      setError(reqData.error || stepsData.error || 'Impossible de charger la demande');
      setLoading(false);
      return;
    }
    const list: Step[] = stepsData.steps || [];
    setRequest(reqData.request || null);
    setSteps(list);
    const nextIndex = typeof opts?.selectIndex === 'number'
      ? Math.min(Math.max(opts.selectIndex, 0), Math.max(list.length - 1, 0))
      : Math.min(selected, Math.max(list.length - 1, 0));
    setSelected(nextIndex);
    syncDraft(list[nextIndex]);
    setLoading(false);
  }, [id, selected, steps.length, syncDraft]);

  useEffect(() => {
    // initial load
    (async () => {
      setLoading(true);
      await load({ selectIndex: 0 });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const current = steps[selected];
  const def = WORKFLOW_STEPS[selected];
  const images = useMemo(() => parseImages(current?.imagesJson), [current?.imagesJson]);
  const locked = selected > 0 && steps[selected - 1]?.status !== 'VALIDATED';
  const dirty = !!current && (draftContent !== (current.content || '') || draftNotes !== (current.humanNotes || ''));

  function selectStep(index: number) {
    const step = steps[index];
    if (!step) return;
    setSelected(index);
    syncDraft(step);
    setError('');
    setNotice('');
    setEditing(false);
  }

  const generate = useCallback(async (stepKey: string) => {
    setBusy('generate');
    setError('');
    setNotice('');
    const res = await fetch(`/api/requests/${id}/workflow/${stepKey}`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!mountedRef.current) return;
    setBusy(null);
    if (!res.ok) {
      setError(data.error || 'Génération impossible');
      return;
    }
    setNotice('Contenu généré automatiquement. Vous pouvez le modifier puis valider.');
    // refresh but keep selection on same step
    const [reqRes, stepsRes] = await Promise.all([
      fetch(`/api/requests/${id}`),
      fetch(`/api/requests/${id}/workflow`),
    ]);
    const reqData = await reqRes.json().catch(() => ({}));
    const stepsData = await stepsRes.json().catch(() => ({}));
    if (!mountedRef.current) return;
    if (reqRes.ok) setRequest(reqData.request || null);
    if (stepsRes.ok) {
      const list: Step[] = stepsData.steps || [];
      setSteps(list);
      const idx = list.findIndex((s) => s.stepKey === stepKey);
      const safeIdx = idx >= 0 ? idx : selected;
      setSelected(safeIdx);
      syncDraft(list[safeIdx]);
    }
  }, [id, selected, syncDraft]);

  // Auto-generate when a pending unlocked step is selected
  useEffect(() => {
    if (loading || busy || !current) return;
    if (current.status !== 'PENDING') return;
    if (locked) return;
    const key = `${current.stepKey}:${current.status}`;
    if (autoKeyRef.current === key) return;
    autoKeyRef.current = key;
    void generate(current.stepKey);
  }, [loading, busy, current, locked, generate]);

  async function save(validate = false) {
    if (!current) return;
    setBusy(validate ? 'validate' : 'save');
    setError('');
    setNotice('');
    const res = await fetch(`/api/requests/${id}/workflow/${current.stepKey}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: draftContent,
        humanNotes: draftNotes,
        validate,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!mountedRef.current) return;
    if (!res.ok) {
      setBusy(null);
      setError(data.error || 'Enregistrement impossible');
      return;
    }

    // reload steps
    const [reqRes, stepsRes] = await Promise.all([
      fetch(`/api/requests/${id}`),
      fetch(`/api/requests/${id}/workflow`),
    ]);
    const reqData = await reqRes.json().catch(() => ({}));
    const stepsData = await stepsRes.json().catch(() => ({}));
    if (!mountedRef.current) return;
    const list: Step[] = stepsRes.ok ? (stepsData.steps || []) : steps;
    if (reqRes.ok) setRequest(reqData.request || null);
    if (stepsRes.ok) setSteps(list);

    if (validate) {
      const nextIndex = Math.min(selected + 1, list.length - 1);
      const nextStep = list[nextIndex];
      setSelected(nextIndex);
      syncDraft(nextStep);
      setEditing(false);
      setNotice(nextIndex !== selected ? 'Étape validée. Passage automatique à l’étape suivante.' : 'Étape validée.');
      // allow auto-generation for next step
      if (nextStep && nextStep.status === 'PENDING') {
        autoKeyRef.current = '';
      }
    } else {
      const cur = list[selected];
      syncDraft(cur);
      setNotice('Modifications enregistrées.');
    }
    setBusy(null);
  }

  if (loading && !request) {
    return (
      <main className="min-h-screen flex items-center justify-center text-slate-500">
        <div className="flex items-center gap-3 bg-white/80 px-5 py-4 rounded-2xl border border-slate-200 shadow-sm">
          <span className="w-5 h-5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
          Chargement de la demande...
        </div>
      </main>
    );
  }

  if (!request) {
    return (
      <main className="min-h-screen flex items-center justify-center">
        <div className="text-center bg-white p-8 rounded-2xl border border-slate-200 shadow-sm">
          <p className="text-red-600 font-medium">{error || 'Demande introuvable'}</p>
          <a href="/dashboard" className="mt-4 inline-block text-indigo-600 hover:underline">Retour dashboard</a>
        </div>
      </main>
    );
  }

  const progress = steps.filter((s) => s.status === 'VALIDATED').length;

  return (
    <main className="min-h-screen pb-10">
      <header className="bg-white/90 backdrop-blur border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-[1500px] mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <a href="/dashboard" className="text-sm text-indigo-600 hover:text-indigo-800 font-medium">← Retour au dashboard</a>
            <h1 className="text-2xl font-semibold text-slate-900 mt-1">Traitement : {request.companyName}</h1>
            <p className="text-sm text-slate-600 mt-0.5">
              {request.service} · {request.region} · <span className="font-medium text-slate-800">{request.status === 'TRAITE' ? 'Traité' : request.status === 'EN_COURS' ? 'En cours' : 'Nouveau'}</span>
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right mr-2 hidden sm:block">
              <div className="text-xs text-slate-500">Progression</div>
              <div className="text-sm font-semibold text-slate-800">{progress}/9 étapes validées</div>
            </div>
            <div className="w-36 h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
              <div className="h-full bg-gradient-to-r from-indigo-500 to-emerald-500 rounded-full transition-all" style={{ width: `${(progress / 9) * 100}%` }} />
            </div>
            {(request.primaryColor || request.secondaryColor) && (
              <div className="flex items-center gap-1 ml-2">
                {request.primaryColor && <span className="w-7 h-7 rounded-full border border-slate-300 shadow-sm" style={{ backgroundColor: request.primaryColor }} title={`Couleur principale: ${request.primaryColor}`} />}
                {request.secondaryColor && <span className="w-7 h-7 rounded-full border border-slate-300 shadow-sm" style={{ backgroundColor: request.secondaryColor }} title={`Couleur secondaire: ${request.secondaryColor}`} />}
              </div>
            )}
            {request.logoPath && <a href={request.logoPath} target="_blank" className="btn-secondary !py-2 !px-3 !text-sm">Voir le logo</a>}
          </div>
        </div>
      </header>

      <div className="max-w-[1500px] mx-auto px-6 py-6 space-y-6">
        {/* Horizontal steps */}
        <section className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Parcours de traitement</h2>
              <p className="text-sm text-slate-500">L’IA génère chaque étape automatiquement. Vous pouvez modifier le texte, puis valider pour passer à la suivante.</p>
            </div>
          </div>
          <div className="overflow-x-auto pb-1">
            <div className="flex gap-3 min-w-[1100px]">
              {WORKFLOW_STEPS.map((step, index) => {
                const state = steps[index]?.status || 'PENDING';
                const isActive = index === selected;
                const isLocked = index > 0 && steps[index - 1]?.status !== 'VALIDATED';
                return (
                  <button
                    key={step.key}
                    onClick={() => selectStep(index)}
                    className={`flex-1 min-w-[120px] text-left rounded-xl border p-3 transition-all ${
                      isActive
                        ? 'border-indigo-400 bg-indigo-50 shadow-sm ring-2 ring-indigo-100'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold ${
                        state === 'VALIDATED' ? 'bg-emerald-500 text-white' : isActive ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
                      }`}>
                        {state === 'VALIDATED' ? '✓' : step.order}
                      </span>
                      {isLocked && state === 'PENDING' && <span className="text-[10px] text-slate-400">Verrouillée</span>}
                    </div>
                    <div className="text-[13px] font-semibold text-slate-800 leading-snug min-h-[38px]">{step.title}</div>
                    <div className={`mt-2 inline-flex text-[10px] px-2 py-0.5 rounded-full border ${statusClass[state]}`}>{statusLabel[state]}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Main step panel */}
        <section className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
            <div>
              <p className="text-sm font-semibold text-indigo-600">Étape {def?.order} sur 9</p>
              <h2 className="text-2xl font-semibold text-slate-900 mt-1">{def?.title}</h2>
              <p className="text-sm text-slate-500 mt-1">{def?.agent}</p>
            </div>
            <div className="flex items-center gap-3">
              {busy === 'generate' && (
                <span className="inline-flex items-center gap-2 text-sm text-indigo-700 bg-indigo-50 border border-indigo-100 px-3 py-2 rounded-lg">
                  <span className="w-4 h-4 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                  Génération automatique en cours...
                </span>
              )}
              <span className={`text-xs px-3 py-1.5 rounded-full border font-medium ${statusClass[current?.status || 'PENDING']}`}>
                {statusLabel[current?.status || 'PENDING']}
              </span>
            </div>
          </div>

          {error && <p className="mt-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>}
          {notice && <p className="mt-4 text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">{notice}</p>}
          {locked && (
            <p className="mt-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
              Cette étape sera disponible après la validation de l’étape {selected}. (Vous pouvez déjà consulter les étapes validées.)
            </p>
          )}

          <div className="mt-6 grid grid-cols-1 xl:grid-cols-[1.1fr_0.9fr] gap-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">Résultat de l’agent</h3>
                  <p className="text-sm text-slate-500">Texte lisible, prêt à être relu. Vous pouvez le modifier avant validation.</p>
                </div>
                <button
                  onClick={() => setEditing((v) => !v)}
                  className="btn-secondary !py-2 !px-3 !text-sm"
                >
                  {editing ? 'Voir le texte' : 'Modifier le texte'}
                </button>
              </div>

              {!editing ? (
                <div className="min-h-[320px] max-h-[70vh] overflow-auto rounded-2xl border border-slate-200 bg-slate-50/60 p-6">
                  {draftContent ? (
                    <MarkdownView content={draftContent} />
                  ) : (
                    <div className="h-full min-h-[260px] flex items-center justify-center text-center text-slate-500">
                      <div>
                        <div className="text-lg font-medium text-slate-700">Aucun contenu pour le moment</div>
                        <p className="text-sm mt-1">La génération automatique va démarrer dès que l’étape est prête.</p>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  <textarea
                    className="input-modern !min-h-[420px] !leading-7 !text-[15px]"
                    value={draftContent}
                    onChange={(e) => setDraftContent(e.target.value)}
                    placeholder="Le contenu généré apparaîtra ici. Vous pouvez le corriger librement..."
                    style={{ fontFamily: 'var(--font-geist-sans), "Segoe UI", Arial, sans-serif' }}
                  />
                  <p className="field-hint">Conseil : gardez un ton clair, simple et orienté client.</p>
                </div>
              )}

              <div>
                <label className="field-label">Notes humaines (optionnel)</label>
                <textarea
                  className="input-modern !min-h-[110px]"
                  value={draftNotes}
                  onChange={(e) => setDraftNotes(e.target.value)}
                  placeholder="Ex : ajuster le ton, changer le CTA, vérifier une information, ajouter une offre..."
                />
                <p className="field-hint">Ces notes vous aident à suivre les corrections demandées avant validation.</p>
              </div>

              <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-5">
                <button
                  onClick={() => current && generate(current.stepKey)}
                  disabled={busy !== null || locked || !current}
                  className="btn-secondary"
                  title="Relancer la génération IA pour cette étape"
                >
                  {busy === 'generate' ? 'Génération...' : 'Régénérer avec l’IA'}
                </button>
                <button
                  onClick={() => save(false)}
                  disabled={busy !== null || !dirty}
                  className="btn-secondary"
                >
                  {busy === 'save' ? 'Enregistrement...' : 'Enregistrer les modifications'}
                </button>
                <button
                  onClick={() => save(true)}
                  disabled={busy !== null || locked || !draftContent.trim()}
                  className="btn-primary"
                >
                  {busy === 'validate' ? 'Validation...' : 'Valider cette étape'}
                </button>
                {current?.validatedAt && (
                  <span className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-lg">
                    Validée le {new Date(current.validatedAt).toLocaleString('fr-FR')}
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
                <h3 className="text-base font-semibold text-slate-900">Contexte client</h3>
                <div className="mt-3 space-y-2 text-sm text-slate-700">
                  <p><span className="text-slate-500">Compagnie :</span> <span className="font-medium text-slate-900">{request.companyName}</span></p>
                  <p><span className="text-slate-500">Service :</span> {request.service}</p>
                  <p><span className="text-slate-500">Région :</span> {request.region}</p>
                  <p><span className="text-slate-500">Typographie principale :</span> {request.mainTypography || '—'}</p>
                  <p><span className="text-slate-500">Typographie secondaire :</span> {request.secondaryTypography || '—'}</p>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500">Couleurs :</span>
                    {request.primaryColor ? <span className="inline-flex items-center gap-1"><span className="w-4 h-4 rounded border" style={{ backgroundColor: request.primaryColor }} />{request.primaryColor}</span> : null}
                    {request.secondaryColor ? <span className="inline-flex items-center gap-1"><span className="w-4 h-4 rounded border" style={{ backgroundColor: request.secondaryColor }} />{request.secondaryColor}</span> : null}
                    {!request.primaryColor && !request.secondaryColor ? '—' : null}
                  </div>
                  {request.extraContext && (
                    <div className="pt-2">
                      <p className="text-slate-500 mb-1">Contexte :</p>
                      <p className="whitespace-pre-wrap leading-6 bg-white border border-slate-200 rounded-xl p-3">{request.extraContext}</p>
                    </div>
                  )}
                </div>
              </div>

              {current?.stepKey === 'images' && (
                <div className="rounded-2xl border border-slate-200 p-5">
                  <h3 className="text-base font-semibold text-slate-900">Images générées</h3>
                  <p className="text-sm text-slate-500 mt-1">Les visuels doivent inclure les composants (nom, service, couleurs, typographies, CTA, logo).</p>
                  {images.length === 0 ? (
                    <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">
                      {busy === 'generate' ? 'Génération des images en cours...' : 'Aucune image pour le moment.'}
                    </div>
                  ) : (
                    <div className="mt-4 space-y-4">
                      {images.map((image, index) => (
                        <div key={`${image.url}-${index}`} className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                          <a href={image.url} target="_blank" className="block bg-slate-100">
                            <img src={image.url} alt={image.name} className="w-full h-auto block" />
                          </a>
                          <div className="p-4">
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-semibold text-slate-900">{image.name}</p>
                              <span className={`text-[11px] px-2 py-0.5 rounded-full border ${image.provider === 'gemini' ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                                {image.provider === 'gemini' ? 'Gemini' : 'Visuel de secours'}
                              </span>
                            </div>
                            <p className="text-sm text-slate-600 mt-1 leading-6">{image.objective}</p>
                            <p className="text-xs text-slate-500 mt-3 leading-5">
                              <span className="font-medium text-slate-700">Composants intégrés :</span> {image.components?.join(' · ')}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
