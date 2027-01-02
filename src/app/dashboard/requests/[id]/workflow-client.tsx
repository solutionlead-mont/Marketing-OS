'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { WORKFLOW_STEPS } from '@/lib/workflow';
import { companyLanguageLabel } from '@/lib/constants';
import ElementsPanel from './elements-panel';
import OffresStudyPanel from './offres-study-panel';
import CapturesStudyPanel from './captures-study-panel';
import RedactionsStudyPanel from './redactions-study-panel';
import ImagesStudyPanel from './images-study-panel';
import ProductionPanel from './production-panel';
import ServicesEditor from './services-editor';

const STRUCTURED_STEP_KEYS = ['offres', 'captures', 'redactions'];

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

type ServiceRow = {
  id: string;
  order: number;
  description: string;
  serviceType: string;
  coverageArea?: string | null;
  languages: string;
  activity: string;
  extraContext?: string | null;
};

type RequestItem = {
  id: string;
  companyName: string;
  languages: string;
  websiteUrl?: string | null;
  facebookUrl?: string | null;
  instagramUrl?: string | null;
  status: 'NOUVEAU' | 'EN_COURS' | 'TRAITE';
  extraContext?: string | null;
  mainTypography?: string | null;
  secondaryTypography?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  logoPath?: string | null;
  extraDocPath?: string | null;
  services?: ServiceRow[];
};

type GeneratedImage = {
  name: string;
  objective: string;
  components: string[];
  prompt: string;
  url: string;
  provider: 'openai' | 'higgsfield' | 'demo';
};

type ResearchProblem = {
  numero: string;
  probleme: string;
  declencheur: string;
  segment: string;
  service: string;
  zones: string;
  douleur: number;
  frequence: number;
  intention: number;
  adequation: number;
  total: number;
  preuves: string[];
  canal: string;
  recommandation: string;
  langue?: string;
};

type ResearchStateUI = {
  report: string;
  problems: ResearchProblem[];
  evidence: Array<{
    id: string;
    citation: string;
    langue: string;
    url: string;
    typeSource: string;
    datePublication: string;
    dateConsultation: string;
    zone: string;
    typePersonne: string;
    theme: string;
  }>;
  keywords: string[];
  sources: string[];
  notes: string[];
  queries: string[];
  sourceHits: number;
  warning?: string | null;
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

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      continue;
    }
    // Bloc de texte entre ``` : affiché tel quel.
    if (trimmed.startsWith('```')) {
      flushList();
      const code: string[] = [];
      while (++i < lines.length && !lines[i].trim().startsWith('```')) code.push(lines[i]);
      blocks.push(<pre key={key++}>{code.join('\n')}</pre>);
      continue;
    }
    // Tableau : ligne « | a | b | » suivie de « |---|---| ».
    if (trimmed.startsWith('|') && /^\|?[\s:|-]*-[\s:|-]*$/.test(lines[i + 1]?.trim() || '')) {
      flushList();
      const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(trimmed);
      const rows: string[][] = [];
      i++;
      while (lines[i + 1]?.trim().startsWith('|')) rows.push(cells(lines[++i]));
      blocks.push(
        <div key={key++} className={`table-scroll table-cards${head.length > 6 ? ' table-cards-wide' : ''}`}>
          <table>
            <thead><tr>{head.map((c, n) => <th key={n}>{renderInline(c)}</th>)}</tr></thead>
            <tbody>{rows.map((r, n) => <tr key={n}>{r.map((c, m) => <td key={m} data-label={head[m]?.replace(/\*\*/g, '')}><div>{renderInline(c)}</div></td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      flushList();
      blocks.push(<hr key={key++} />);
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed);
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
      list.items.push(ul[1].replace(/^\[ \]\s*/, '☐ ').replace(/^\[x\]\s*/i, '☑ '));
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

type VersionItem = {
  id: string;
  version: number;
  source: string;
  author: string | null;
  createdAt: string;
  content: string | null;
  imagesJson: string | null;
  elementsJson: string | null;
  humanNotes: string | null;
};

const VERSION_SOURCE_LABELS: Record<string, string> = {
  auto: 'Sauvegarde automatique',
  manual: 'Sauvegarde manuelle',
  generate: 'Génération IA',
  restore: 'Restauration',
  agent: 'Agent',
};

export default function RequestWorkflowClient({ id }: { id: string }) {
  const [request, setRequest] = useState<RequestItem | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [selected, setSelected] = useState(0);
  const [draftContent, setDraftContent] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'generate' | 'save' | 'validate' | 'research' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(false);
  const [cascadeWarning, setCascadeWarning] = useState<{ stepKey: string; title: string }[]>([]);
  const [versions, setVersions] = useState<VersionItem[] | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [viewingVersion, setViewingVersion] = useState<VersionItem | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  // Fiches avatars (étape « Services & avatars ») : le panneau signale son contenu.
  const [profileCount, setProfileCount] = useState(0);
  const [profileReloadKey, setProfileReloadKey] = useState(0);
  // Phases 1-4 : rapport, problèmes scorés et preuves — sélection humaine obligatoire.
  const [research, setResearch] = useState<ResearchStateUI | null>(null);
  const [selectedProblems, setSelectedProblems] = useState<string[]>([]);
  const autoSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  // Recharge les fiches Offres quand l'étude les a recréées.
  const [offersRevision, setOffersRevision] = useState(0);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  /** Rafraîchit le document de l'étape OFFRES après une action du panneau d'étude. */
  const refreshAfterOffresStudy = useCallback(async (offersRegenerated?: boolean) => {
    if (offersRegenerated) setOffersRevision((v) => v + 1);
    const res = await fetch(`/api/requests/${id}/workflow`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !mountedRef.current) return;
    const list: Step[] = data.steps || [];
    setSteps(list);
    const step = list[selectedRef.current];
    if (step?.stepKey === 'offres') syncDraft(step);
  }, [id, syncDraft]);
  const [capturesRevision, setCapturesRevision] = useState(0);
  /** Rafraîchit le document de l'étape CAPTURES après une action du panneau. */
  const refreshAfterCapturesStudy = useCallback(async (capturesRegenerated?: boolean) => {
    if (capturesRegenerated) setCapturesRevision((v) => v + 1);
    const res = await fetch(`/api/requests/${id}/workflow`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !mountedRef.current) return;
    const list: Step[] = data.steps || [];
    setSteps(list);
    const step = list[selectedRef.current];
    if (step?.stepKey === 'captures') syncDraft(step);
  }, [id, syncDraft]);

  const [redactionsRevision, setRedactionsRevision] = useState(0);
  /** Rafraîchit le document de l'étape RÉDACTIONS après une action du panneau. */
  const refreshAfterRedactionsStudy = useCallback(async (adsChanged?: boolean) => {
    if (adsChanged) setRedactionsRevision((v) => v + 1);
    const res = await fetch(`/api/requests/${id}/workflow`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !mountedRef.current) return;
    const list: Step[] = data.steps || [];
    setSteps(list);
    const step = list[selectedRef.current];
    if (step?.stepKey === 'redactions') syncDraft(step);
  }, [id, syncDraft]);

  /** Rafraîchit le document de l'étape IMAGES après une action du panneau. */
  const refreshAfterImagesStudy = useCallback(async () => {
    const res = await fetch(`/api/requests/${id}/workflow`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !mountedRef.current) return;
    const list: Step[] = data.steps || [];
    setSteps(list);
    const step = list[selectedRef.current];
    if (step?.stepKey === 'images') syncDraft(step);
  }, [id, syncDraft]);

  const load = useCallback(async (opts?: { selectIndex?: number }) => {
    if (!id) return;
    setLoading((prev) => prev && steps.length === 0 ? true : prev);
    setError('');
    const [reqRes, stepsRes, researchRes] = await Promise.all([
      fetch(`/api/requests/${id}`),
      fetch(`/api/requests/${id}/workflow`),
      fetch(`/api/requests/${id}/avatars`),
    ]);
    const reqData = await reqRes.json().catch(() => ({}));
    const stepsData = await stepsRes.json().catch(() => ({}));
    const researchData = await researchRes.json().catch(() => ({}));
    if (!mountedRef.current) return;
    if (!reqRes.ok || !stepsRes.ok) {
      setError(reqData.error || stepsData.error || 'Impossible de charger la demande');
      setLoading(false);
      return;
    }
    const list: Step[] = stepsData.steps || [];
    setRequest(reqData.request || null);
    setSteps(list);
    setResearch(researchData.research || null);
    // Compteur des fiches avatars — pilote l'affichage de la porte d'entrée (étude de marché).
    fetch(`/api/requests/${id}/workflow/profile/elements`)
      .then(async (r) => {
        if (!r.ok) return;
        const d = (await r.json().catch(() => ({}))) as { elements?: unknown[] };
        if (mountedRef.current && Array.isArray(d.elements)) setProfileCount(d.elements.length);
      })
      .catch(() => {});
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
  const isStructured = !!current && STRUCTURED_STEP_KEYS.includes(current.stepKey);
  const def = WORKFLOW_STEPS[selected];
  const images = useMemo(() => parseImages(current?.imagesJson), [current?.imagesJson]);
  const locked = selected > 0 && steps[selected - 1]?.status !== 'VALIDATED';
  const dirty = !!current && (draftContent !== (current.content || '') || draftNotes !== (current.humanNotes || ''));
  const isProfile = current?.stepKey === 'profile';

  async function selectStep(index: number) {
    const step = steps[index];
    if (!step) return;
    let list = steps;
    // Sauvegarde avant de quitter l'étape si des modifications sont en attente.
    if (dirty && index !== selected) {
      const saved = await save(false, 'manual');
      if (!saved) return; // échec : on reste sur l'étape, le message d'erreur s'affiche
      list = saved;
    }
    const target = list[index] || step;
    setSelected(index);
    syncDraft(target);
    setError('');
    setNotice('');
    setEditing(false);
    setCascadeWarning([]);
    setVersionsOpen(false);
    setViewingVersion(null);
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
    if (Array.isArray(data.invalidated) && data.invalidated.length) {
      setCascadeWarning(data.invalidated);
    }
    const parts = ['Contenu généré automatiquement. Vous pouvez le modifier puis valider.'];
    if (data.apiError) parts.push(`⚠️ ${data.apiError}`);
    if (data.warning) parts.push(`⚠️ ${data.warning}`);
    setNotice(parts.join(' '));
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

  // Auto-generate when a pending unlocked step is selected.
  // Exceptions : « Services & avatars » se déclenche au bouton « Démarrer une étude »,
  // « Offres », « Captures », « Rédactions » et « Images » sont pilotées par leur panneau (première ouverture).
  useEffect(() => {
    if (loading || busy || !current) return;
    if (current.status !== 'PENDING') return;
    if (current.stepKey === 'profile' || current.stepKey === 'offres' || current.stepKey === 'captures' || current.stepKey === 'redactions' || current.stepKey === 'images') return;
    if (locked) return;
    const key = `${current.stepKey}:${current.status}`;
    if (autoKeyRef.current === key) return;
    autoKeyRef.current = key;
    void generate(current.stepKey);
  }, [loading, busy, current, locked, generate]);

  /** Phases 1-4 : étude client + problèmes scorés. ARRÊT OBLIGATOIRE avant avatars. */
  const runMarketStudy = useCallback(async () => {
    setBusy('research');
    setError('');
    setNotice('');
    const res = await fetch(`/api/requests/${id}/avatars`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'research' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!mountedRef.current) return;
    if (!res.ok) {
      setBusy(null);
      setError(data.error || 'Étude client impossible');
      return;
    }

    setResearch({
      report: data.content || '',
      problems: Array.isArray(data.problems) ? data.problems : [],
      evidence: Array.isArray(data.evidence) ? data.evidence : [],
      keywords: Array.isArray(data.keywords) ? data.keywords : [],
      sources: Array.isArray(data.sources) ? data.sources : [],
      notes: Array.isArray(data.notes) ? data.notes : [],
      queries: Array.isArray(data.queries) ? data.queries : [],
      sourceHits: typeof data.sourceHits === 'number' ? data.sourceHits : 0,
      warning: data.warning,
    });
    setSelectedProblems([]);

    const [reqRes, stepsRes] = await Promise.all([
      fetch(`/api/requests/${id}`),
      fetch(`/api/requests/${id}/workflow`),
    ]);
    const reqData = await reqRes.json().catch(() => ({}));
    const stepsData = await stepsRes.json().catch(() => ({}));
    if (!mountedRef.current) return;
    if (reqRes.ok) setRequest(reqData.request || null);
    const stepList: Step[] = stepsRes.ok ? (stepsData.steps || []) : steps;
    if (stepsRes.ok) setSteps(stepList);
    const idx = Math.max(stepList.findIndex((s) => s.stepKey === 'profile'), 0);
    setSelected(idx);
    syncDraft(stepList[idx]);
    if (Array.isArray(data.invalidated) && data.invalidated.length) {
      setCascadeWarning(data.invalidated);
    }

    setBusy(null);
    const parts: string[] = [
      `Étude client (phases 1-4) terminée : ${(data.problems || []).length} problème(s) scoré(s), ${(data.evidence || []).length} preuve(s) P-xx.`,
      ...((data.problems || []).length
        ? ['ARRÊT OBLIGATOIRE : sélectionnez ci-dessous les problèmes à garder avant de construire les avatars.']
        : []),
    ];
    if (Array.isArray(data.notes) && data.notes.length) parts.push(data.notes.join(' '));
    if (data.warning) parts.push(`⚠️ ${data.warning}`);
    setNotice(parts.join(' '));
  }, [id, steps, syncDraft]);

  /** Phases 5-6 : construit les fiches AV-xx pour les problèmes retenus par l'humain. */
  const buildAvatars = useCallback(async (selected: string[]) => {
    setBusy('research');
    setError('');
    setNotice('');
    const res = await fetch(`/api/requests/${id}/avatars`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'avatars', selected }),
    });
    const data = await res.json().catch(() => ({}));
    if (!mountedRef.current) return;
    if (!res.ok) {
      setBusy(null);
      setError(data.error || 'Construction des avatars impossible');
      return;
    }

    const count = typeof data.elementCount === 'number' ? data.elementCount : 0;
    setProfileCount(count);
    setProfileReloadKey((k) => k + 1);

    const [reqRes, stepsRes] = await Promise.all([
      fetch(`/api/requests/${id}`),
      fetch(`/api/requests/${id}/workflow`),
    ]);
    const reqData = await reqRes.json().catch(() => ({}));
    const stepsData = await stepsRes.json().catch(() => ({}));
    if (!mountedRef.current) return;
    if (reqRes.ok) setRequest(reqData.request || null);
    const stepList: Step[] = stepsRes.ok ? (stepsData.steps || []) : steps;
    if (stepsRes.ok) setSteps(stepList);
    const idx = Math.max(stepList.findIndex((s) => s.stepKey === 'profile'), 0);
    setSelected(idx);
    syncDraft(stepList[idx]);
    if (Array.isArray(data.invalidated) && data.invalidated.length) {
      setCascadeWarning(data.invalidated);
    }

    setBusy(null);
    const parts: string[] = [
      `Phases 5-6 terminées : ${count} fiche(s) avatar construite(s) pour ${selected.length} problème(s) retenu(s).`,
    ];
    if (data.verification) parts.push(`Vérification : ${data.verification}`);
    if (data.recommendedAvatar) parts.push(`Recommandation : ${data.recommendedAvatar}`);
    if (data.warning) parts.push(`⚠️ ${data.warning}`);
    setNotice(parts.join(' '));
  }, [id, steps, syncDraft]);

  async function save(validate = false, source: 'auto' | 'manual' = 'manual'): Promise<Step[] | null> {
    if (!current) return null;
    setBusy(validate ? 'validate' : 'save');
    setError('');
    if (!validate && source === 'manual') setNotice('');
    const res = await fetch(`/api/requests/${id}/workflow/${current.stepKey}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: draftContent,
        humanNotes: draftNotes,
        validate,
        source,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!mountedRef.current) return null;
    if (!res.ok) {
      setBusy(null);
      setError(data.error || 'Enregistrement impossible');
      return null;
    }

    // Étape validée modifiée → avertissement d'invalidation en cascade.
    if (Array.isArray(data.invalidated) && data.invalidated.length) {
      setCascadeWarning(data.invalidated);
    } else if (!validate) {
      setCascadeWarning([]);
    }

    // reload steps
    const [reqRes, stepsRes] = await Promise.all([
      fetch(`/api/requests/${id}`),
      fetch(`/api/requests/${id}/workflow`),
    ]);
    const reqData = await reqRes.json().catch(() => ({}));
    const stepsData = await stepsRes.json().catch(() => ({}));
    if (!mountedRef.current) return null;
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
    } else if (source === 'manual') {
      const cur = list[selected];
      syncDraft(cur);
      setNotice('Modifications enregistrées.');
    }
    setBusy(null);
    return list;
  }

  /* ---------- Éléments structurés : après une mutation, on resynchronise ---------- */

  const handleElementsChanged = useCallback(
    async (invalidated: { stepKey: string; title: string; stepOrder: number }[]) => {
      const [reqRes, stepsRes] = await Promise.all([
        fetch(`/api/requests/${id}`),
        fetch(`/api/requests/${id}/workflow`),
      ]);
      const reqData = await reqRes.json().catch(() => ({}));
      const stepsData = await stepsRes.json().catch(() => ({}));
      if (!mountedRef.current) return;
      const list: Step[] = stepsRes.ok ? (stepsData.steps || []) : [];
      if (reqRes.ok) setRequest(reqData.request || null);
      if (stepsRes.ok && list.length) {
        setSteps(list);
        // On réaligne le brouillon sur le nouveau contenu dérivé des éléments,
        // sinon l'autosave renverrait l'ancien texte par-dessus.
        const idx = list.findIndex((s) => s.stepKey === current?.stepKey);
        if (idx >= 0) {
          setSelected(idx);
          setDraftContent(list[idx].content || '');
          setDraftNotes(list[idx].humanNotes || '');
        }
      }
      if (invalidated.length) setCascadeWarning(invalidated);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id, current?.stepKey],
  );

  /* ---------- Sauvegarde automatique (1,5 s après la dernière modification) ---------- */

  useEffect(() => {
    if (!dirty || !current || busy) return;
    if (autoSaveRef.current) clearTimeout(autoSaveRef.current);
    autoSaveRef.current = setTimeout(() => {
      void save(false, 'auto');
    }, 1500);
    return () => {
      if (autoSaveRef.current) clearTimeout(autoSaveRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, draftContent, draftNotes, busy, current?.stepKey]);

  /* ---------- Versions de l'étape ---------- */

  async function loadVersions() {
    if (!current) return;
    const res = await fetch(`/api/requests/${id}/workflow/${current.stepKey}/versions`);
    const data = await res.json().catch(() => ({}));
    if (!mountedRef.current) return;
    setVersions(res.ok ? (data.versions || []) : []);
  }

  function toggleVersions() {
    if (versionsOpen) {
      setVersionsOpen(false);
      setViewingVersion(null);
      return;
    }
    setVersionsOpen(true);
    setVersions(null);
    setViewingVersion(null);
    void loadVersions();
  }

  async function restoreVersion(v: VersionItem) {
    if (!current || restoringId) return;
    setRestoringId(v.id);
    setError('');
    const res = await fetch(`/api/requests/${id}/workflow/${current.stepKey}/versions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ versionId: v.id }),
    });
    const data = await res.json().catch(() => ({}));
    if (!mountedRef.current) return;
    setRestoringId(null);
    if (!res.ok) {
      setError(data.error || 'Restauration impossible');
      return;
    }
    const stepsRes = await fetch(`/api/requests/${id}/workflow`);
    const stepsData = await stepsRes.json().catch(() => ({}));
    const list: Step[] = stepsRes.ok ? (stepsData.steps || []) : steps;
    if (stepsRes.ok) setSteps(list);
    const idx = list.findIndex((s) => s.stepKey === current.stepKey);
    if (idx >= 0) {
      setSelected(idx);
      syncDraft(list[idx]);
    }
    // Une restauration peut changer le nombre de fiches avatars : on recharge le panneau.
    if (current.stepKey === 'profile') setProfileReloadKey((k) => k + 1);
    if (Array.isArray(data.invalidated) && data.invalidated.length) {
      setCascadeWarning(data.invalidated);
    }
    setNotice(`Version ${v.version} restaurée.`);
    setViewingVersion(null);
    void loadVersions(); // la restauration crée elle-même une nouvelle version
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
        <div className="max-w-[1500px] mx-auto px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex items-baseline gap-3 min-w-0">
            <a href="/dashboard" className="text-xs text-indigo-600 hover:text-indigo-800 font-medium shrink-0">← Accueil</a>
            <h1 className="text-lg font-semibold text-slate-900 truncate">Traitement : {request.companyName}</h1>
            <p className="text-xs text-slate-500 truncate hidden sm:block">
              {request.services?.length || 0} service{(request.services?.length || 0) > 1 ? 's' : ''} · <span className="font-medium text-slate-800">{request.status === 'TRAITE' ? 'Traité' : request.status === 'EN_COURS' ? 'En cours' : 'Nouveau'}</span>
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500 hidden sm:inline">Progression</span>
              <span className="text-xs font-semibold text-slate-800">{progress}/{steps.length}</span>
              <div className="w-24 h-1.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
                <div className="h-full bg-gradient-to-r from-indigo-500 to-emerald-500 rounded-full transition-all" style={{ width: `${(progress / Math.max(steps.length, 1)) * 100}%` }} />
              </div>
            </div>
            {(request.primaryColor || request.secondaryColor) && (
              <div className="flex items-center gap-1">
                {request.primaryColor && <span className="w-5 h-5 rounded-full border border-slate-300 shadow-sm" style={{ backgroundColor: request.primaryColor }} title={`Couleur principale: ${request.primaryColor}`} />}
                {request.secondaryColor && <span className="w-5 h-5 rounded-full border border-slate-300 shadow-sm" style={{ backgroundColor: request.secondaryColor }} title={`Couleur secondaire: ${request.secondaryColor}`} />}
              </div>
            )}
            {request.logoPath && <a href={request.logoPath} target="_blank" className="btn-secondary !py-1.5 !px-3 !text-xs">Logo</a>}
          </div>
        </div>
      </header>

      <div className="max-w-[1500px] mx-auto px-3 sm:px-6 py-4 space-y-4">
        {/* Horizontal steps — stepper compact */}
        <section className="bg-white border border-slate-200 rounded-2xl shadow-sm px-4 py-2.5">
          <div className="flex items-center gap-3 overflow-x-auto">
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider shrink-0 hidden lg:inline">Parcours</span>
            <div className="flex gap-2 flex-1 min-w-[760px]">
              {WORKFLOW_STEPS.map((step, index) => {
                const state = steps[index]?.status || 'PENDING';
                const isActive = index === selected;
                const isLocked = index > 0 && steps[index - 1]?.status !== 'VALIDATED';
                return (
                  <button
                    key={step.key}
                    onClick={() => selectStep(index)}
                    title={`${step.title} — ${statusLabel[state]}${isLocked && state === 'PENDING' ? ' (verrouillée)' : ''}`}
                    className={`flex-1 min-w-[110px] flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-all ${
                      isActive
                        ? 'border-indigo-400 bg-indigo-50 shadow-sm ring-2 ring-indigo-100'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <span className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold shrink-0 ${
                      state === 'VALIDATED' ? 'bg-emerald-500 text-white' : isActive ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
                    }`}>
                      {state === 'VALIDATED' ? '✓' : step.order}
                    </span>
                    <span className="text-xs font-semibold text-slate-800 truncate min-w-0" title={step.title}>{step.title}</span>
                    {state === 'GENERATED' && (
                      <span className={`ml-auto shrink-0 inline-flex text-[9px] px-1.5 py-0.5 rounded-full border ${statusClass[state]}`}>{statusLabel[state]}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Main step panel */}
        <section className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
            <div>
              <p className="text-sm font-semibold text-indigo-600">Étape {def?.order} sur {steps.length}</p>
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
              {busy === 'research' && (
                <span className="inline-flex items-center gap-2 text-sm text-indigo-700 bg-indigo-50 border border-indigo-100 px-3 py-2 rounded-lg">
                  <span className="w-4 h-4 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                  Étude de marché en cours : recherche Reddit + analyse IA...
                </span>
              )}
              <span className={`text-xs px-3 py-1.5 rounded-full border font-medium ${statusClass[current?.status || 'PENDING']}`}>
                {statusLabel[current?.status || 'PENDING']}
              </span>
            </div>
          </div>

          {error && <p className="mt-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>}
          {notice && <p className="mt-4 text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">{notice}</p>}
          {cascadeWarning.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
              <span>
                ⚠️ Étapes suivantes remises au statut « À vérifier » :{' '}
                <span className="font-semibold">{cascadeWarning.map((s) => s.title).join(', ')}</span>.
                Leur contenu reste affiché mais doit être re-validé.
              </span>
              <button onClick={() => setCascadeWarning([])} className="btn-secondary !py-1 !px-3 !text-xs shrink-0">
                Ignorer l’avertissement
              </button>
            </div>
          )}
          {locked && (
            <p className="mt-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
              Cette étape sera disponible après la validation de l’étape {selected}. (Vous pouvez déjà consulter les étapes validées.)
            </p>
          )}

          <div className="mt-6 grid grid-cols-1 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] gap-6">
            <div className="min-w-0 space-y-4">
              {current?.stepKey === 'offres' && !locked && (
                <OffresStudyPanel
                  requestId={id}
                  locked={locked || busy !== null}
                  onChanged={refreshAfterOffresStudy}
                />
              )}
              {current?.stepKey === 'captures' && !locked && (
                <CapturesStudyPanel
                  requestId={id}
                  locked={locked || busy !== null}
                  onChanged={refreshAfterCapturesStudy}
                />
              )}
              {current?.stepKey === 'redactions' && !locked && (
                <RedactionsStudyPanel
                  requestId={id}
                  locked={locked || busy !== null}
                  onChanged={refreshAfterRedactionsStudy}
                />
              )}
              {current?.stepKey === 'images' && !locked && (
                <ImagesStudyPanel
                  requestId={id}
                  locked={locked || busy !== null}
                  autoStart={current.status === 'PENDING'}
                  onChanged={refreshAfterImagesStudy}
                />
              )}
              {current?.stepKey === 'production' && !locked && <ProductionPanel requestId={id} />}
              {isStructured && current && (
                <ElementsPanel
                  key={
                    current.stepKey === 'offres'
                      ? `offres-${offersRevision}`
                      : current.stepKey === 'captures'
                        ? `captures-${capturesRevision}`
                        : current.stepKey === 'redactions'
                          ? `redactions-${redactionsRevision}`
                          : current.stepKey
                  }
                  requestId={id}
                  stepKey={current.stepKey}
                  locked={locked || busy !== null}
                  onChanged={(inv) => void handleElementsChanged(inv)}
                  title={
                    current.stepKey === 'offres'
                      ? 'Fiches Offres (OF-001…) + composants + messages & variantes'
                      : current.stepKey === 'captures'
                        ? 'Architectures de capture (CA-001… / IDs stables CAP-xx)'
                        : 'Publicités (RE-001… / IDs stables AD-xx)'
                  }
                  subtitle={
                    current.stepKey === 'offres'
                      ? 'Une offre par problème et segment (IDs stables O-xx conservés pour la traçabilité). Composants GA/BO/LM/RA/UR, Message global MG-001 et Variantes VA-001 : laissez vides les éléments non pertinents. Les champs modifiés à la main ne sont jamais écrasés.'
                      : current.stepKey === 'captures'
                        ? 'Une architecture par offre validée : textes par langue, questions de qualification, coordonnées, CTA, confirmation et (tunnel) les 2 pages + script VSL 10 étapes. Les champs modifiés à la main ne sont jamais écrasés.'
                        : current.stepKey === 'redactions'
                          ? 'Fiches publicités (21 champs, P.P.S., conformité Meta) : hooks H1–H4, body B1, CTA C1 enregistrés séparément ; + HOOK / + BODY / + CTA au numéro suivant. Les champs modifiés à la main ne sont jamais écrasés.'
                          : undefined
                  }
                />
              )}
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">{current?.stepKey === 'production' ? 'Rapport de lancement' : 'Résultat de l’agent'}</h3>
                  <p className="text-sm text-slate-500">
                    {isStructured
                      ? 'Document dérivé des éléments structurés ci-dessus (lecture seule).'
                      : current?.stepKey === 'production'
                        ? 'Conseils de l’IA pour lancer les publicités ci-dessus : points à confirmer, ordre, réglages et vérifications.'
                        : 'Texte lisible, prêt à être relu. Vous pouvez le modifier avant validation.'}
                  </p>
                </div>
                {!isStructured && (
                  <button
                    onClick={() => setEditing((v) => !v)}
                    className="btn-secondary !py-2 !px-3 !text-sm"
                  >
                    {editing ? 'Voir le texte' : 'Modifier le texte'}
                  </button>
                )}
              </div>

              {!editing || isStructured ? (
                <div className="min-h-[320px] max-h-[70vh] overflow-auto rounded-2xl border border-slate-200 bg-slate-50/60 p-3 sm:p-6">
                  {draftContent ? (
                    <MarkdownView content={draftContent} />
                  ) : (
                    <div className="h-full min-h-[260px] flex items-center justify-center text-center text-slate-500">
                      <div>
                        <div className="text-lg font-medium text-slate-700">Aucun contenu pour le moment</div>
                        <p className="text-sm mt-1">
                          {isProfile
                            ? 'Cliquez sur « Démarrer l’étude client » : l’agent produit le rapport des phases 1-4, puis vous choisissez les problèmes avant de construire les fiches avatars.'
                            : 'La génération automatique va démarrer dès que l’étape est prête.'}
                        </p>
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
                {isProfile ? (
                  <button
                    onClick={() => void runMarketStudy()}
                    disabled={busy !== null || locked || !current}
                    className="btn-primary"
                    title="Protocole 6 phases : phases 1-4 (rapport + problèmes scorés), arrêt obligatoire, puis fiches avatars"
                  >
                    {busy === 'research' ? 'Étude client en cours...' : '▶ Démarrer l’étude client (phases 1-4)'}
                  </button>
                ) : current?.stepKey === 'captures' ? (
                  <span className="text-xs text-slate-500">
                    Utilisez « ↻ Vérifier les offres » ou « ↻ Régénérer » par architecture ci-dessus.
                  </span>
                ) : current?.stepKey === 'redactions' ? (
                  <span className="text-xs text-slate-500">
                    Utilisez « ↻ Générer ce qui manque », « + 1 pub » ou « ↻ Régénérer » par publicité ci-dessus.
                  </span>
                ) : current?.stepKey === 'images' ? (
                  <span className="text-xs text-slate-500">
                    Générez, corrigez et validez chaque image dans « Visuels publicitaires » ci-dessus.
                  </span>
                ) : (
                  <button
                    onClick={() => current && generate(current.stepKey)}
                    disabled={busy !== null || locked || !current}
                    className="btn-secondary"
                    title="Relancer la génération IA pour cette étape"
                  >
                    {busy === 'generate' ? 'Génération...' : current?.stepKey === 'production' ? 'Régénérer le rapport' : 'Régénérer avec l’IA'}
                  </button>
                )}
                <button
                  onClick={() => save(false)}
                  disabled={busy !== null || !dirty}
                  className="btn-secondary"
                >
                  {busy === 'save' ? 'Enregistrement...' : 'Enregistrer les modifications'}
                </button>
                <button
                  onClick={toggleVersions}
                  disabled={busy !== null || !current}
                  className="btn-secondary"
                  title="Consulter et restaurer les versions précédentes de cette étape"
                >
                  🕘 Versions
                </button>
                <button
                  onClick={() => save(true)}
                  disabled={busy !== null || locked || !draftContent.trim() || (isProfile && profileCount === 0)}
                  className="btn-primary"
                  title={isProfile && profileCount === 0 ? 'Terminez l’étude client (phases 1-6) et validez au moins une fiche avatar.' : undefined}
                >
                  {busy === 'validate' ? 'Validation...' : 'Valider cette étape'}
                </button>
                {current?.validatedAt && (
                  <span className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-lg">
                    Validée le {new Date(current.validatedAt).toLocaleString('fr-FR')}
                  </span>
                )}
              </div>
              {/* Répété ici : le message du haut de page est hors écran quand on clique « Valider ». */}
              {error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>}

              {versionsOpen && (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="text-sm font-semibold text-slate-900">Historique des versions — {def?.title}</h4>
                    <button onClick={() => { setVersionsOpen(false); setViewingVersion(null); }} className="text-xs text-slate-500 hover:text-slate-700">
                      Fermer
                    </button>
                  </div>
                  <div className="mt-3 space-y-2 max-h-[300px] overflow-auto">
                    {versions === null ? (
                      <p className="text-sm text-slate-500">Chargement de l’historique…</p>
                    ) : versions.length === 0 ? (
                      <p className="text-sm text-slate-500">Aucune version enregistrée pour cette étape.</p>
                    ) : (
                      versions.map((v) => (
                        <div key={v.id} className="bg-white border border-slate-200 rounded-xl px-3 py-2 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs text-slate-600">
                              <span className="font-semibold text-slate-800">Version {v.version}</span>
                              {' · '}{VERSION_SOURCE_LABELS[v.source] || v.source}
                              {' · '}{new Date(v.createdAt).toLocaleString('fr-FR')}
                              {v.author ? ` · ${v.author}` : ''}
                            </span>
                            <span className="flex gap-2">
                              <button onClick={() => setViewingVersion(viewingVersion?.id === v.id ? null : v)} className="btn-secondary !py-1 !px-2 !text-xs">
                                {viewingVersion?.id === v.id ? 'Masquer' : 'Consulter'}
                              </button>
                              <button
                                onClick={() => void restoreVersion(v)}
                                disabled={restoringId !== null}
                                className="btn-secondary !py-1 !px-2 !text-xs"
                              >
                                {restoringId === v.id ? 'Restauration…' : 'Restaurer'}
                              </button>
                            </span>
                          </div>
                          {viewingVersion?.id === v.id && (
                            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 max-h-[280px] overflow-auto">
                              {v.content ? (
                                <MarkdownView content={v.content} />
                              ) : (
                                <p className="text-sm text-slate-500">Cette version ne contient pas de texte.</p>
                              )}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
                <h3 className="text-base font-semibold text-slate-900">Contexte client</h3>
                <div className="mt-3 space-y-2 text-sm text-slate-700">
                  <p><span className="text-slate-500">Compagnie :</span> <span className="font-medium text-slate-900">{request.companyName}</span></p>
                  <p><span className="text-slate-500">Langue(s) :</span> {companyLanguageLabel(request.languages)}</p>
                  {(request.services?.length ?? 0) > 0 && (
                    <ServicesEditor
                      requestId={id}
                      services={request.services!}
                      disabled={busy !== null}
                      onSaved={(services) => setRequest((prev) => (prev ? { ...prev, services } : prev))}
                    />
                  )}
                  {(request.websiteUrl || request.facebookUrl || request.instagramUrl) && (
                    <div className="flex flex-wrap gap-3 pt-1 text-xs font-medium">
                      {request.websiteUrl && <a href={request.websiteUrl} target="_blank" className="text-indigo-600 hover:underline">Site web</a>}
                      {request.facebookUrl && <a href={request.facebookUrl} target="_blank" className="text-indigo-600 hover:underline">Facebook</a>}
                      {request.instagramUrl && <a href={request.instagramUrl} target="_blank" className="text-indigo-600 hover:underline">Instagram</a>}
                    </div>
                  )}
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

              {current?.stepKey === 'images' && images.length > 0 && (
                <details className="rounded-2xl border border-slate-200 p-5">
                  <summary className="cursor-pointer text-sm font-semibold text-slate-700">Anciennes images ({images.length}) — remplacées par « Visuels publicitaires »</summary>
                    <div className="mt-4 space-y-4">
                      {images.map((image, index) => (
                        <div key={`${image.url}-${index}`} className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                          <a href={image.url} target="_blank" className="block bg-slate-100">
                            <img src={image.url} alt={image.name} className="w-full h-auto block" />
                          </a>
                          <div className="p-4">
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-semibold text-slate-900">{image.name}</p>
                              <span className={`text-[11px] px-2 py-0.5 rounded-full border ${
                                image.provider === 'openai'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : image.provider === 'higgsfield'
                                    ? 'bg-blue-50 text-blue-700 border-blue-200'
                                    : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}>
                                {image.provider === 'openai' ? 'OpenAI' : image.provider === 'higgsfield' ? 'Higgsfield' : 'Visuel de secours'}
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
                </details>
              )}
            </div>
          </div>

          {/* ARRÊT OBLIGATOIRE (phase 4) : sélection humaine des problèmes avant construction des avatars */}
          {isProfile && research && research.problems.length > 0 && (
            <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50/70 p-3 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="max-w-3xl">
                  <h3 className="text-base font-semibold text-amber-900">
                    Arrêt obligatoire — quels problèmes garder ?
                  </h3>
                  <p className="text-sm text-amber-800 mt-1">
                    Aucun avatar n’a été créé avant votre réponse. Cochez les problèmes à retenir : l’agent construira alors
                    une fiche par problème validé et par langue ciblée (phase 5), puis vérifiera les preuves (phase 6).
                    Le score classe les opportunités documentées, pas la taille du marché.
                  </p>
                </div>
                <button
                  onClick={() => void buildAvatars(selectedProblems)}
                  disabled={busy !== null || selectedProblems.length === 0 || locked}
                  className="btn-primary sm:shrink-0"
                  title={selectedProblems.length === 0 ? 'Sélectionnez au moins un problème' : 'Construire les fiches avatars (phases 5-6)'}
                >
                  {busy === 'research'
                    ? 'Construction en cours...'
                    : `▶ Construire les avatars (${selectedProblems.length} problème${selectedProblems.length > 1 ? 's' : ''})`}
                </button>
              </div>

              <div className="table-cards table-cards-wide mt-4 overflow-x-auto rounded-xl border border-amber-200 bg-white">
                <table className="w-full text-sm text-left">
                  <thead className="bg-amber-100/60 text-xs uppercase text-amber-900">
                    <tr>
                      <th className="px-3 py-2 w-10">Garder</th>
                      <th className="px-3 py-2">N°</th>
                      <th className="px-3 py-2">Problème permanent / déclencheur</th>
                      <th className="px-3 py-2">Segment · Service · Zones</th>
                      <th className="px-3 py-2 text-center">D / F / I / A</th>
                      <th className="px-3 py-2 text-center">Total</th>
                      <th className="px-3 py-2">Preuves</th>
                      <th className="px-3 py-2">Canal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-amber-100">
                    {research.problems.map((p) => {
                      const num = String(p.numero);
                      const checked = selectedProblems.includes(num);
                      return (
                        <tr key={num} className={checked ? 'bg-indigo-50/50' : ''}>
                          <td data-label="Garder" className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={busy !== null}
                              onChange={() =>
                                setSelectedProblems((prev) =>
                                  prev.includes(num) ? prev.filter((v) => v !== num) : [...prev, num],
                                )
                              }
                              className="w-4 h-4 accent-indigo-600"
                              aria-label={`Garder le problème ${num}`}
                            />
                          </td>
                          <td data-label="N°" className="px-3 py-2 font-semibold text-slate-800">{num}</td>
                          <td data-label="Problème / déclencheur" className="px-3 py-2 text-slate-800">
                            <div>
                              <div className="font-medium">{p.probleme}</div>
                              <div className="text-xs text-slate-500 mt-0.5">{p.declencheur}</div>
                              {p.recommandation && <div className="text-xs text-slate-500 mt-0.5">{p.recommandation}</div>}
                            </div>
                          </td>
                          <td data-label="Segment · Service · Zones" className="px-3 py-2 text-xs text-slate-600">
                            <div>
                              <div>{p.segment}</div>
                              <div>{p.service} · {p.zones}</div>
                            </div>
                          </td>
                          <td data-label="D / F / I / A" className="px-3 py-2 text-center font-mono text-xs text-slate-700 whitespace-nowrap">
                            <div>{p.douleur} / {p.frequence} / {p.intention} / {p.adequation}</div>
                          </td>
                          <td data-label="Total" className="px-3 py-2 text-center font-semibold text-slate-900">
                            <div>
                              {p.total}/20
                              {p.adequation <= 2 && <div className="text-[10px] text-red-600 font-normal">écarté (A≤2)</div>}
                            </div>
                          </td>
                          <td data-label="Preuves" className="px-3 py-2 text-xs text-indigo-700">{p.preuves.join(', ') || 'aucune'}</td>
                          <td data-label="Canal" className="px-3 py-2 text-xs text-slate-600">{p.canal}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {research.evidence.length > 0 && (
                <details className="mt-3 text-xs text-amber-900">
                  <summary className="cursor-pointer font-medium">
                    Registre de preuves ({research.evidence.length} extrait{research.evidence.length > 1 ? 's' : ''} P-xx)
                  </summary>
                  <div className="table-cards mt-2 overflow-x-auto rounded-xl border border-amber-200 bg-white">
                    <table className="w-full text-left">
                      <thead className="bg-amber-100/60 text-[11px] uppercase">
                        <tr>
                          <th className="px-2 py-1.5">ID</th>
                          <th className="px-2 py-1.5">Citation exacte</th>
                          <th className="px-2 py-1.5">Langue</th>
                          <th className="px-2 py-1.5">Source / URL</th>
                          <th className="px-2 py-1.5">Zone</th>
                          <th className="px-2 py-1.5">Type</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-amber-100">
                        {research.evidence.map((e) => (
                          <tr key={e.id}>
                            <td data-label="ID" className="px-2 py-1.5 font-semibold">{e.id}</td>
                            <td data-label="Citation exacte" className="px-2 py-1.5 text-slate-700"><div>« {e.citation} »</div></td>
                            <td data-label="Langue" className="px-2 py-1.5">{e.langue}</td>
                            <td data-label="Source / URL" className="px-2 py-1.5">
                              <a href={e.url} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline">
                                {e.typeSource} ↗
                              </a>
                            </td>
                            <td data-label="Zone" className="px-2 py-1.5">{e.zone}</td>
                            <td data-label="Type" className="px-2 py-1.5">{e.typePersonne}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </div>
          )}

          {/* Étude terminée sans problème : l'étape suivante doit rester visible après un rechargement. */}
          {isProfile && research && research.problems.length === 0 && busy !== 'research' && (
            <div role="status" className="mt-6 rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
              <h3 className="text-base font-semibold text-amber-900">Aucun avatar possible pour le moment</h3>
              <p className="text-sm text-amber-800 mt-1">
                La dernière étude n’a proposé aucun problème à sélectionner. Complétez les services et les zones avec
                « Modifier les services et les zones », dans la section Contexte client, puis relancez l’étude.
              </p>
            </div>
          )}

          {/* Étape 2 — Fiches avatars (AV-xx) : construites après sélection humaine (phases 5-6) */}
          {isProfile && (
            <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="max-w-3xl">
                  <h3 className="text-base font-semibold text-slate-900">
                    Fiches avatars à cibler en publicité
                    {profileCount > 0 && (
                      <span className="ml-2 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-full">
                        {profileCount} fiche{profileCount > 1 ? 's' : ''}
                      </span>
                    )}
                  </h3>
                  <p className="text-sm text-slate-500 mt-1">
                    Chaque fiche décrit UN seul problème précis, le niveau de conscience de l’avatar, ses hésitations et
                    les promesses qui le font avancer. Une fiche par avatar ; si vous ciblez le français et l’anglais,
                    deux fiches pour le même problème. Modifiez-les librement : elles alimentent les offres et les captures.
                  </p>
                </div>
                {profileCount > 0 && (
                  <button
                    onClick={() => {
                      if (window.confirm('Relancer l’étude client (phases 1-4) remplacera le rapport et la sélection de problèmes. Les fiches avatars actuelles restent jusqu’à la construction (phases 5-6). Continuer ?')) {
                        void runMarketStudy();
                      }
                    }}
                    disabled={busy !== null || locked}
                    className="btn-secondary !py-2 !px-3 !text-sm"
                    title="Relance les phases 1-4 : rapport, problèmes scorés et registre de preuves"
                  >
                    {busy === 'research' ? 'Étude client en cours...' : '↻ Relancer l’étude client (phases 1-4)'}
                  </button>
                )}
              </div>

              {busy === 'research' && (
                <div className="mt-4 flex items-center gap-3 text-sm text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-xl px-4 py-3">
                  <span className="w-4 h-4 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                  Étude client en cours (phases 1-4) : analyse de l’entreprise, des zones et des concurrents, collecte de verbatims, registre de preuves P-xx et scores D/F/I/A. Cela peut prendre jusqu’à une minute.
                </div>
              )}

              {profileCount === 0 ? (
                <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                  <div className="text-sm font-medium text-slate-700">
                    Les fiches avatars ne sont pas disponibles tant que l’agent n’a pas fait son travail.
                  </div>
                  <p className="text-sm text-slate-500 mt-1 max-w-xl mx-auto">
                    Cliquez sur « Démarrer l’étude client » : l’agent produit le rapport des phases 1-4 (entreprise, zones,
                    concurrents, mots-clés, preuves P-xx et problèmes scorés), puis vous choisissez les problèmes à garder
                    avant la construction des fiches AV-xx (phases 5-6).
                  </p>
                  <button
                    onClick={() => void runMarketStudy()}
                    disabled={busy !== null || locked}
                    className="btn-primary mt-4"
                  >
                    {busy === 'research' ? 'Étude client en cours...' : '▶ Démarrer l’étude client (phases 1-4)'}
                  </button>
                </div>
              ) : (
                <div className="mt-4">
                  <ElementsPanel
                    key={profileReloadKey}
                    requestId={id}
                    stepKey="profile"
                    locked={locked || busy !== null}
                    onChanged={(inv) => void handleElementsChanged(inv)}
                    title="Fiches avatars"
                    subtitle="Une fiche = 1 segment = 1 seul problème permanent = 1 langue, 34 champs avec étiquettes de preuve [CITATION P-xx] / [HYPOTHÈSE] et score D/F/I/A. ID stable (AV-01, AV-02…) pour la traçabilité."
                    onElementsLoaded={setProfileCount}
                  />
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
