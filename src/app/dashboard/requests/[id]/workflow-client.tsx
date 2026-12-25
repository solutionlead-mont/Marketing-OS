'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { WORKFLOW_STEPS } from '@/lib/workflow';
import { SERVICE_TYPES, companyLanguageLabel, labelOf } from '@/lib/constants';
import { normalizeAvatars, type AvatarItem, type AvatarVerbatim } from '@/lib/avatars';
import ElementsPanel from './elements-panel';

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
  avatars?: Array<{
    id: string;
    order: number;
    name: string;
    demographics?: string | null;
    problem: string;
    situation: string;
    psychology: string;
    targetService?: string | null;
    verbatims?: string | null;
  }>;
};

type GeneratedImage = {
  name: string;
  objective: string;
  components: string[];
  prompt: string;
  url: string;
  provider: 'higgsfield' | 'demo';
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

function AvatarField({
  label,
  value,
  onChange,
  placeholder,
  required,
  rows = 2,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  required?: boolean;
  rows?: number;
}) {
  return (
    <div>
      <span className="field-label">
        {label}
        {required ? ' *' : ''}
      </span>
      <textarea
        className="input-modern !min-h-[64px] !text-[13px] !leading-5"
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  );
}

function AvatarCard({
  avatar,
  index,
  total,
  serviceOptions,
  onChange,
  onMove,
  onRemove,
  onVerbatimChange,
  onVerbatimAdd,
  onVerbatimRemove,
}: {
  avatar: AvatarItem;
  index: number;
  total: number;
  serviceOptions: string[];
  onChange: (patch: Partial<AvatarItem>) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
  onVerbatimChange: (vIndex: number, patch: Partial<AvatarVerbatim>) => void;
  onVerbatimAdd: () => void;
  onVerbatimRemove: (vIndex: number) => void;
}) {
  const iconBtn =
    'w-7 h-7 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-sm';

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <span className="shrink-0 w-7 h-7 rounded-full bg-indigo-600 text-white text-xs font-bold inline-flex items-center justify-center">
          {index + 1}
        </span>
        <input
          className="input-modern !py-2 font-semibold flex-1 min-w-0"
          value={avatar.name}
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder="Nom de l’avatar (ex : Le propriétaire pressé)"
        />
        <div className="shrink-0 flex items-center gap-1">
          <button type="button" className={iconBtn} onClick={() => onMove(-1)} disabled={index === 0} title="Monter">↑</button>
          <button type="button" className={iconBtn} onClick={() => onMove(1)} disabled={index === total - 1} title="Descendre">↓</button>
          <button
            type="button"
            className={`${iconBtn} !text-red-600 !border-red-200 hover:!bg-red-50`}
            onClick={onRemove}
            title="Supprimer cet avatar"
          >
            ✕
          </button>
        </div>
      </div>

      <AvatarField
        label="Profil (démographie)"
        value={avatar.demographics}
        onChange={(v) => onChange({ demographics: v })}
        placeholder="Ex : 35-50 ans, propriétaire, revenu moyen, Montréal"
      />
      <AvatarField
        label="Problème spécifique"
        required
        value={avatar.problem}
        onChange={(v) => onChange({ problem: v })}
        placeholder="Le problème exact que votre service peut régler pour cet avatar"
      />
      <AvatarField
        label="Profil situationnel"
        value={avatar.situation}
        onChange={(v) => onChange({ situation: v })}
        placeholder="Contexte de vie ou de travail, contraintes, déclencheur"
      />
      <AvatarField
        label="Profil psychologique"
        value={avatar.psychology}
        onChange={(v) => onChange({ psychology: v })}
        placeholder="Croyances, peurs, motivations, objections"
      />

      <div>
        <span className="field-label">Service visé</span>
        <input
          className="input-modern !py-2 !text-sm"
          list="workflow-service-options"
          value={avatar.targetService}
          onChange={(e) => onChange({ targetService: e.target.value })}
          placeholder="Tous les services"
        />
        <datalist id="workflow-service-options">
          {serviceOptions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        {serviceOptions.length === 0 && (
          <p className="field-hint mt-1">Aucun service renseigné sur cette demande.</p>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="field-label !mb-0">Verbatims prospects (mots pour mots)</span>
          <button
            type="button"
            onClick={onVerbatimAdd}
            className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
          >
            + Ajouter un verbatim
          </button>
        </div>
        {avatar.verbatims.length === 0 ? (
          <p className="field-hint mt-1.5">
            Aucun verbatim. Ceux collectés sur Reddit pendant l’étude de marché s’affichent ici.
          </p>
        ) : (
          <div className="space-y-2 mt-2">
            {avatar.verbatims.map((q, vIndex) => (
              <div key={vIndex} className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                <div className="flex items-start gap-2">
                  <textarea
                    className="input-modern !min-h-[52px] !text-[13px] !leading-5 flex-1 min-w-0"
                    value={q.text}
                    onChange={(e) => onVerbatimChange(vIndex, { text: e.target.value })}
                    placeholder="Citation mot pour mot du prospect"
                  />
                  <button
                    type="button"
                    className={`${iconBtn} !text-red-600 !border-red-200 hover:!bg-red-50`}
                    onClick={() => onVerbatimRemove(vIndex)}
                    title="Retirer ce verbatim"
                  >
                    ✕
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
                  <input
                    className="input-modern !py-1.5 !text-xs"
                    value={q.source}
                    onChange={(e) => onVerbatimChange(vIndex, { source: e.target.value })}
                    placeholder="Source : r/subreddit — titre"
                  />
                  <input
                    className="input-modern !py-1.5 !text-xs"
                    value={q.url || ''}
                    onChange={(e) => onVerbatimChange(vIndex, { url: e.target.value })}
                    placeholder="URL (facultatif)"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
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
  const [avatars, setAvatars] = useState<AvatarItem[]>([]);
  const [avatarsSaved, setAvatarsSaved] = useState('[]');
  const [selected, setSelected] = useState(0);
  const [draftContent, setDraftContent] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'generate' | 'save' | 'validate' | 'research' | 'avatars' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(false);
  const [cascadeWarning, setCascadeWarning] = useState<{ stepKey: string; title: string }[]>([]);
  const [versions, setVersions] = useState<VersionItem[] | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [viewingVersion, setViewingVersion] = useState<VersionItem | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const autoSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const avatarSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
    const avatarList = normalizeAvatars(reqData.request?.avatars);
    setAvatars(avatarList);
    setAvatarsSaved(JSON.stringify(avatarList));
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
  const avatarsDirty = JSON.stringify(avatars) !== avatarsSaved;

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

  // Auto-generate when a pending unlocked step is selected.
  // Exception : l'étape « Services & avatars » ne se déclenche qu'au clic sur
  // le bouton « Démarrer une étude de marché ».
  useEffect(() => {
    if (loading || busy || !current) return;
    if (current.status !== 'PENDING') return;
    if (current.stepKey === 'profile') return;
    if (locked) return;
    const key = `${current.stepKey}:${current.status}`;
    if (autoKeyRef.current === key) return;
    autoKeyRef.current = key;
    void generate(current.stepKey);
  }, [loading, busy, current, locked, generate]);

  /** Étude de marché : recherche Reddit + analyse IA, écrit les avatars dans l'interface. */
  const runMarketStudy = useCallback(async () => {
    setBusy('research');
    setError('');
    setNotice('');
    const res = await fetch(`/api/requests/${id}/avatars`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!mountedRef.current) return;
    if (!res.ok) {
      setBusy(null);
      setError(data.error || 'Étude de marché impossible');
      return;
    }

    const list: AvatarItem[] = normalizeAvatars(data.avatars);
    setAvatars(list);
    setAvatarsSaved(JSON.stringify(list));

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

    setBusy(null);
    const parts: string[] = [];
    parts.push(
      data.contentUpdated === false
        ? `Étude de marché terminée : ${list.length} avatar(s) ajouté(s). L’étape est déjà validée, le résumé n’a pas été modifié.`
        : `Étude de marché terminée : ${list.length} avatar(s) ajouté(s)${
            typeof data.sourceHits === 'number' && data.sourceHits > 0
              ? `, ${data.sourceHits} verbatim(s) collecté(s) sur ${Array.isArray(data.sources) && data.sources.length ? data.sources.join(', ') : 'les forums'}`
              : ''
          }.`,
    );
    if (Array.isArray(data.notes) && data.notes.length) parts.push(data.notes.join(' '));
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

  /* ---------- Avatars (étape 1) ---------- */

  function updateAvatar(index: number, patch: Partial<AvatarItem>) {
    setAvatars((v) => v.map((a, i) => (i === index ? { ...a, ...patch } : a)));
  }

  function moveAvatar(index: number, dir: -1 | 1) {
    setAvatars((v) => {
      const target = index + dir;
      if (target < 0 || target >= v.length) return v;
      const next = [...v];
      const tmp = next[index];
      next[index] = next[target];
      next[target] = tmp;
      return next;
    });
  }

  function removeAvatar(index: number) {
    setAvatars((v) => v.filter((_, i) => i !== index));
  }

  function addAvatar() {
    setAvatars((v) => [
      ...v,
      { name: '', demographics: '', problem: '', situation: '', psychology: '', targetService: '', verbatims: [] },
    ]);
  }

  function updateVerbatim(aIndex: number, vIndex: number, patch: Partial<AvatarVerbatim>) {
    setAvatars((v) =>
      v.map((a, i) =>
        i !== aIndex
          ? a
          : { ...a, verbatims: a.verbatims.map((q, j) => (j === vIndex ? { ...q, ...patch } : q)) },
      ),
    );
  }

  function addVerbatim(aIndex: number) {
    setAvatars((v) =>
      v.map((a, i) => (i !== aIndex ? a : { ...a, verbatims: [...a.verbatims, { text: '', source: '' }] })),
    );
  }

  function removeVerbatim(aIndex: number, vIndex: number) {
    setAvatars((v) =>
      v.map((a, i) => (i !== aIndex ? a : { ...a, verbatims: a.verbatims.filter((_, j) => j !== vIndex) })),
    );
  }

  async function saveAvatars(auto = false) {
    const cleaned = avatars.filter((a) => a.name.trim() && a.problem.trim());
    if (cleaned.length !== avatars.length) {
      // Sauvegarde automatique : on attend que les champs soient complets.
      if (!auto) setError('Chaque avatar doit avoir un nom et un problème spécifique avant enregistrement.');
      return;
    }
    setBusy('avatars');
    if (!auto) {
      setError('');
      setNotice('');
    }
    const res = await fetch(`/api/requests/${id}/avatars`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ avatars: cleaned }),
    });
    const data = await res.json().catch(() => ({}));
    if (!mountedRef.current) return;
    setBusy(null);
    if (!res.ok) {
      setError(data.error || 'Enregistrement impossible');
      return;
    }
    const list: AvatarItem[] = normalizeAvatars(data.avatars);
    setAvatars(list);
    setAvatarsSaved(JSON.stringify(list));
    if (!auto) setNotice('Avatars enregistrés.');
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

  useEffect(() => {
    if (!avatarsDirty || busy) return;
    if (avatarSaveRef.current) clearTimeout(avatarSaveRef.current);
    avatarSaveRef.current = setTimeout(() => {
      void saveAvatars(true);
    }, 1500);
    return () => {
      if (avatarSaveRef.current) clearTimeout(avatarSaveRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avatarsDirty, avatars, busy]);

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
        <div className="max-w-[1500px] mx-auto px-6 py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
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

      <div className="max-w-[1500px] mx-auto px-6 py-4 space-y-4">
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
                    <span className="text-xs font-semibold text-slate-800 truncate">{step.title}</span>
                    <span className={`ml-auto shrink-0 inline-flex text-[9px] px-1.5 py-0.5 rounded-full border ${statusClass[state]}`}>{statusLabel[state]}</span>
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

          <div className="mt-6 grid grid-cols-1 xl:grid-cols-[1.1fr_0.9fr] gap-6">
            <div className="space-y-4">
              {isStructured && current && (
                <ElementsPanel
                  requestId={id}
                  stepKey={current.stepKey}
                  locked={locked || busy !== null}
                  onChanged={(inv) => void handleElementsChanged(inv)}
                />
              )}
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">Résultat de l’agent</h3>
                  <p className="text-sm text-slate-500">
                    {isStructured
                      ? 'Document dérivé des éléments structurés ci-dessus (lecture seule).'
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
                {isProfile ? (
                  <button
                    onClick={() => void runMarketStudy()}
                    disabled={busy !== null || locked || !current}
                    className="btn-primary"
                    title="Recherche Reddit puis analyse IA : définit tous les avatars à cibler"
                  >
                    {busy === 'research' ? 'Étude de marché en cours...' : '▶ Démarrer une étude de marché'}
                  </button>
                ) : (
                  <button
                    onClick={() => current && generate(current.stepKey)}
                    disabled={busy !== null || locked || !current}
                    className="btn-secondary"
                    title="Relancer la génération IA pour cette étape"
                  >
                    {busy === 'generate' ? 'Génération...' : 'Régénérer avec l’IA'}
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
                  disabled={busy !== null || locked || !draftContent.trim() || (isProfile && avatars.length === 0)}
                  className="btn-primary"
                  title={isProfile && avatars.length === 0 ? 'Lancez l’étude de marché et validez au moins un avatar.' : undefined}
                >
                  {busy === 'validate' ? 'Validation...' : 'Valider cette étape'}
                </button>
                {current?.validatedAt && (
                  <span className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-lg">
                    Validée le {new Date(current.validatedAt).toLocaleString('fr-FR')}
                  </span>
                )}
              </div>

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
                    <div>
                      <p className="text-slate-500 mb-1">Services :</p>
                      <ul className="space-y-1.5">
                        {request.services!.map((s) => (
                          <li key={s.id} className="bg-white border border-slate-200 rounded-lg p-2.5 text-xs leading-5">
                            <span className="font-semibold text-slate-800">{s.order}. {labelOf(SERVICE_TYPES, s.serviceType)}</span>
                            <p className="text-slate-600 mt-0.5">{s.description}</p>
                            {s.coverageArea && <p className="text-slate-500 mt-0.5">Périmètre : {s.coverageArea}</p>}
                          </li>
                        ))}
                      </ul>
                    </div>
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
                              <span className={`text-[11px] px-2 py-0.5 rounded-full border ${image.provider === 'higgsfield' ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                                {image.provider === 'higgsfield' ? 'Higgsfield' : 'Visuel de secours'}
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

          {/* Étape 1 — Avatars à cibler */}
          {isProfile && (
            <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="max-w-3xl">
                  <h3 className="text-base font-semibold text-slate-900">
                    Avatars à cibler en publicité
                    {avatars.length > 0 && (
                      <span className="ml-2 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-full">
                        {avatars.length} avatar{avatars.length > 1 ? 's' : ''}
                      </span>
                    )}
                  </h3>
                  <p className="text-sm text-slate-500 mt-1">
                    {avatars.length === 0
                      ? 'L’agent définit les avatars à partir des informations saisies manuellement. Il fait d’abord une recherche sur les forums (Reddit, Canada et États-Unis) pour recueillir ce que disent les prospects, mot pour mot, puis ajoute ici chaque avatar avec son problème spécifique et son profil situationnel et psychologique.'
                      : 'Chaque avatar possède un problème spécifique et son propre profil situationnel et psychologique. Modifiez-les librement : ils servent de base à la structure publicitaire.'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={addAvatar}
                    disabled={busy !== null}
                    className="btn-secondary !py-2 !px-3 !text-sm"
                  >
                    + Ajouter un avatar
                  </button>
                  <button
                    onClick={() => void saveAvatars()}
                    disabled={busy !== null || !avatarsDirty}
                    className="btn-primary !py-2 !px-3 !text-sm"
                  >
                    {busy === 'avatars' ? 'Enregistrement...' : 'Enregistrer les avatars'}
                  </button>
                </div>
              </div>

              {busy === 'research' && (
                <div className="mt-4 flex items-center gap-3 text-sm text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-xl px-4 py-3">
                  <span className="w-4 h-4 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                  Étude de marché en cours : recherche sur Reddit (Canada / États-Unis), puis analyse IA des verbatims. Cela peut prendre jusqu’à une minute.
                </div>
              )}

              {avatars.length === 0 ? (
                <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                  <div className="text-sm font-medium text-slate-700">Aucun avatar pour le moment</div>
                  <p className="text-sm text-slate-500 mt-1 max-w-xl mx-auto">
                    Cliquez sur « Démarrer une étude de marché » : l’agent interroge les forums, recueille les
                    questions et avis des prospects mot pour mot, puis écrit directement les avatars dans cette interface.
                  </p>
                  <button
                    onClick={() => void runMarketStudy()}
                    disabled={busy !== null || locked}
                    className="btn-primary mt-4"
                  >
                    {busy === 'research' ? 'Étude de marché en cours...' : '▶ Démarrer une étude de marché'}
                  </button>
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-1 xl:grid-cols-2 gap-4">
                  {avatars.map((avatar, index) => (
                    <AvatarCard
                      key={avatar.id || `draft-${index}`}
                      avatar={avatar}
                      index={index}
                      total={avatars.length}
                      serviceOptions={(request.services || []).map((s) => s.description)}
                      onChange={(patch) => updateAvatar(index, patch)}
                      onMove={(dir) => moveAvatar(index, dir)}
                      onRemove={() => removeAvatar(index)}
                      onVerbatimChange={(vIndex, patch) => updateVerbatim(index, vIndex, patch)}
                      onVerbatimAdd={() => addVerbatim(index)}
                      onVerbatimRemove={(vIndex) => removeVerbatim(index, vIndex)}
                    />
                  ))}
                </div>
              )}

              {avatarsDirty && avatars.length > 0 && (
                <p className="mt-3 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Modifications non enregistrées sur les avatars.
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
