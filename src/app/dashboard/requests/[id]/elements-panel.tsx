'use client';

import { useCallback, useEffect, useState } from 'react';

type ElementField = {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'list' | 'select' | 'file' | 'repeatable';
  placeholder?: string;
  options?: string[];
  visibleWhen?: { key: string; is: string };
};

type Draft = Record<string, string | string[]>;

type StructuredElement = {
  id: string;
  stableId: string;
  order: number;
  data: Record<string, unknown>;
  previousData: Record<string, unknown> | null;
  status: string; // A_VALIDER | VALIDATED
  source: string; // agent | human | regenerate
};

type InvalidatedStep = { stepKey: string; title: string; stepOrder: number };

const STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  A_VALIDER: { label: 'À valider', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  VALIDATED: { label: 'Validé', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
};

const SOURCE_LABELS: Record<string, string> = {
  agent: 'Agent IA',
  human: 'Édition manuelle',
  regenerate: 'Régénéré par l’IA',
};

function displayValue(field: ElementField, value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  if (Array.isArray(value)) {
    const items = value.map((v) => String(v).trim()).filter(Boolean);
    return items.length ? (field.type === 'repeatable' ? items.join(' | ') : items.join(', ')) : '—';
  }
  return String(value);
}

function dataToDraft(fields: ElementField[], data: Record<string, unknown>): Draft {
  const draft: Draft = {};
  for (const f of fields) {
    const v = data[f.key];
    draft[f.key] = f.type === 'repeatable'
      ? (Array.isArray(v) ? v.map(String) : [])
      : Array.isArray(v) ? v.join(', ') : v === undefined || v === null ? '' : String(v);
  }
  return draft;
}

function draftToData(fields: ElementField[], draft: Draft): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const f of fields) {
    if (f.type === 'repeatable') {
      const list = (Array.isArray(draft[f.key]) ? (draft[f.key] as string[]) : []).map((s) => String(s).trim()).filter(Boolean);
      if (list.length) data[f.key] = list;
      continue;
    }
    const raw = typeof draft[f.key] === 'string' ? (draft[f.key] as string).trim() : '';
    if (!raw) continue;
    data[f.key] = f.type === 'list'
      ? raw.split(/[,;]+/).map((s) => s.trim()).filter(Boolean)
      : raw;
  }
  return data;
}

function elementTitle(el: StructuredElement): string {
  const t =
    el.data.messageGlobal || el.data.nom || el.data.titre || el.data.probleme || el.data.headlineOptin || el.data.statement || el.data.label || el.data.title ||
    (el.data.offreCible ? `Capture ${el.data.offreCible}` : '') ||
    (el.data.avatarCible ? `Offre pour ${el.data.avatarCible}` : '');
  return typeof t === 'string' && t.trim() ? t.trim().replace(/\s+/g, ' ').slice(0, 90) : el.stableId;
}

function isFieldVisible(field: ElementField, data: Record<string, unknown>): boolean {
  if (!field.visibleWhen) return true;
  return data[field.visibleWhen.key] === field.visibleWhen.is;
}

export default function ElementsPanel({
  requestId,
  stepKey,
  locked,
  onChanged,
  title,
  subtitle,
  onElementsLoaded,
}: {
  requestId: string;
  stepKey: string;
  locked: boolean;
  onChanged: (invalidated: InvalidatedStep[]) => void;
  /** Titre du panneau (défaut : « Éléments structurés »). */
  title?: string;
  /** Sous-titre expliquant la traçabilité (défaut : IDs O/CAP/AD). */
  subtitle?: string;
  /** Nombre d'éléments après chaque chargement — permet à la page d'afficher la porte d'entrée. */
  onElementsLoaded?: (count: number) => void;
}) {
  const [elements, setElements] = useState<StructuredElement[]>([]);
  const [fields, setFields] = useState<ElementField[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'save' | 'add' | 'regen' | 'delete' | null>(null);
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [adding, setAdding] = useState(false);
  const [addDraft, setAddDraft] = useState<Draft>({});
  const [viewingPreviousId, setViewingPreviousId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/requests/${requestId}/workflow/${stepKey}/elements`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || 'Chargement des éléments impossible');
      setLoading(false);
      return;
    }
    const list = data.elements || [];
    setElements(list);
    setFields(data.fields || []);
    onElementsLoaded?.(list.length);
    setLoading(false);
  }, [requestId, stepKey, onElementsLoaded]);

  useEffect(() => {
    setLoading(true);
    setError('');
    setEditingId(null);
    setAdding(false);
    setViewingPreviousId(null);
    void load();
  }, [load]);

  async function mutate(fn: () => Promise<Response>): Promise<boolean> {
    setError('');
    const res = await fn();
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || 'Opération impossible');
      return false;
    }
    await load();
    onChanged(Array.isArray(data.invalidated) ? data.invalidated : []);
    return true;
  }

  function startEdit(el: StructuredElement) {
    setEditingId(el.id);
    setDraft(dataToDraft(fields, el.data));
    setViewingPreviousId(null);
    setAdding(false);
  }

  async function saveEdit(el: StructuredElement) {
    setBusy('save');
    const ok = await mutate(() =>
      fetch(`/api/requests/${requestId}/workflow/${stepKey}/elements/${el.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: draftToData(fields, draft) }),
      }),
    );
    setBusy(null);
    if (ok) setEditingId(null);
  }

  async function addElement() {
    setBusy('add');
    const ok = await mutate(() =>
      fetch(`/api/requests/${requestId}/workflow/${stepKey}/elements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: draftToData(fields, addDraft) }),
      }),
    );
    setBusy(null);
    if (ok) {
      setAdding(false);
      setAddDraft({});
    }
  }

  async function regenElement(el: StructuredElement) {
    setBusy('regen');
    await mutate(() =>
      fetch(`/api/requests/${requestId}/workflow/${stepKey}/elements/${el.id}/regenerate`, { method: 'POST' }),
    );
    setBusy(null);
    setEditingId(null);
  }

  async function deleteElement(el: StructuredElement) {
    if (!window.confirm(`Supprimer ${el.stableId} — ${elementTitle(el)} ? Les autres éléments ne sont pas touchés.`)) return;
    setBusy('delete');
    await mutate(() =>
      fetch(`/api/requests/${requestId}/workflow/${stepKey}/elements/${el.id}`, { method: 'DELETE' }),
    );
    setBusy(null);
  }

  /** Téléversement d'un document PDF (« Contexte supplémentaire ») vers /api/upload. */
  async function uploadFile(file: File | undefined, onChange: (k: string, v: string | string[]) => void, key: string) {
    if (!file) return;
    setError('');
    const form = new FormData();
    form.append('file', file);
    form.append('folder', 'avatars');
    const res = await fetch('/api/upload', { method: 'POST', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || 'Téléversement du document impossible');
      return;
    }
    onChange(key, String(data.path || ''));
  }

  const renderFields = (values: Record<string, unknown>, readOnly = true) => (
    <dl className="mt-3 space-y-1.5">
      {fields.filter((f) => isFieldVisible(f, values)).map((f) => (
        <div key={f.key} className="grid grid-cols-[140px_1fr] gap-2 text-sm">
          <dt className="text-slate-500 font-medium">{f.label}</dt>
          <dd className={`text-slate-800 ${f.type === 'textarea' || f.type === 'repeatable' ? 'whitespace-pre-wrap' : ''}`}>
            {f.type === 'file' && typeof values[f.key] === 'string' && values[f.key] ? (
              <a href={String(values[f.key])} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline">
                Voir le document PDF
              </a>
            ) : f.type === 'repeatable' && Array.isArray(values[f.key]) && (values[f.key] as unknown[]).length ? (
              <ul className="list-disc pl-4 space-y-1">
                {(values[f.key] as unknown[]).map((item, i) => (
                  <li key={i}>{String(item)}</li>
                ))}
              </ul>
            ) : (
              displayValue(f, values[f.key])
            )}
          </dd>
        </div>
      ))}
    </dl>
  );

  const renderForm = (values: Draft, onChange: (k: string, v: string | string[]) => void) => (
    <div className="mt-3 space-y-3">
      {fields.filter((f) => isFieldVisible(f, values)).map((f) => {
        const current = values[f.key];
        if (f.type === 'repeatable') {
          const items = Array.isArray(current) ? current : [];
          return (
            <div key={f.key}>
              <label className="field-label">{f.label}</label>
              <div className="space-y-2">
                {items.map((item, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <textarea
                      className="input-modern !min-h-[64px]"
                      value={item}
                      placeholder={f.placeholder}
                      onChange={(e) => onChange(f.key, items.map((v, j) => (j === i ? e.target.value : v)))}
                    />
                    <button
                      type="button"
                      onClick={() => onChange(f.key, items.filter((_, j) => j !== i))}
                      className="mt-1 shrink-0 text-xs text-slate-400 hover:text-red-600 px-1"
                      title="Retirer cette entrée"
                    >
                      ✕
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => onChange(f.key, [...items, ''])}
                  className="btn-secondary !py-1 !px-2.5 !text-xs"
                >
                  + Ajouter {f.label.toLowerCase()}
                </button>
              </div>
            </div>
          );
        }
        return (
          <div key={f.key}>
            <label className="field-label">{f.label}</label>
            {f.type === 'textarea' ? (
              <textarea
                className="input-modern !min-h-[90px]"
                value={typeof current === 'string' ? current : ''}
                placeholder={f.placeholder}
                onChange={(e) => onChange(f.key, e.target.value)}
              />
            ) : f.type === 'select' ? (
              <select
                className="input-modern"
                value={typeof current === 'string' ? current : ''}
                onChange={(e) => onChange(f.key, e.target.value)}
              >
                <option value="">— Choisir —</option>
                {(f.options || []).map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            ) : f.type === 'file' ? (
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  className="text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-200 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-50"
                  onChange={(e) => void uploadFile(e.target.files?.[0], onChange, f.key)}
                />
                {typeof current === 'string' && current ? (
                  <a href={current} target="_blank" rel="noreferrer" className="text-xs text-indigo-600 hover:underline">
                    Voir le PDF joint
                  </a>
                ) : (
                  <span className="text-xs text-slate-400">Aucun document</span>
                )}
              </div>
            ) : (
              <input
                className="input-modern"
                value={typeof current === 'string' ? current : ''}
                placeholder={f.placeholder}
                onChange={(e) => onChange(f.key, e.target.value)}
              />
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{title || 'Éléments structurés'}</h3>
          <p className="text-sm text-slate-500">
            {subtitle || (
              <>
                Chaque élément a un ID stable ({stepKey === 'offres' ? 'O-01, O-02…' : stepKey === 'captures' ? 'CAP-01, CAP-02…' : stepKey === 'profile' ? 'AV-01, AV-02…' : 'AD-01, AD-02…'}) pour la traçabilité. Régénérer un élément ne touche pas aux autres.
              </>
            )}
          </p>
        </div>
        {!adding && (
          <button
            onClick={() => { setAdding(true); setAddDraft({}); }}
            disabled={locked || busy !== null}
            className="btn-secondary !py-2 !px-3 !text-sm"
          >
            + Ajouter un élément
          </button>
        )}
      </div>

      {error && <p className="mt-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>}

      {adding && (
        <div className="mt-4 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-900">Nouvel élément (statut : Validé)</span>
            <button onClick={() => setAdding(false)} className="text-xs text-slate-500 hover:text-slate-700">Annuler</button>
          </div>
          {renderForm(addDraft, (k, v) => setAddDraft((d) => ({ ...d, [k]: v })))}
          <div className="mt-3 flex gap-2">
            <button onClick={() => void addElement()} disabled={busy !== null} className="btn-primary !py-2 !px-4 !text-sm">
              {busy === 'add' ? 'Ajout…' : 'Ajouter'}
            </button>
          </div>
        </div>
      )}

      <div className="mt-4 space-y-3">
        {loading ? (
          <p className="text-sm text-slate-500">Chargement des éléments…</p>
        ) : elements.length === 0 && !adding ? (
          <p className="text-sm text-slate-500">
            Aucun élément pour l’instant. Générez cette étape avec l’IA ou ajoutez un élément manuellement.
          </p>
        ) : (
          elements.map((el) => {
            const status = STATUS_LABELS[el.status] || STATUS_LABELS.A_VALIDER;
            const isEditing = editingId === el.id;
            const showPrevious = viewingPreviousId === el.id && !!el.previousData;
            return (
              <div key={el.id} className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-indigo-100 text-indigo-800 border border-indigo-200 font-mono">
                      {el.stableId}
                    </span>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${status.cls}`}>
                      {status.label}
                    </span>
                    <span className="text-[11px] text-slate-400">{SOURCE_LABELS[el.source] || el.source}</span>
                  </div>
                  {!isEditing && (
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        onClick={() => startEdit(el)}
                        disabled={locked || busy !== null}
                        className="btn-secondary !py-1 !px-2.5 !text-xs"
                      >
                        Modifier
                      </button>
                      {el.previousData && (
                        <button
                          onClick={() => setViewingPreviousId(showPrevious ? null : el.id)}
                          className="btn-secondary !py-1 !px-2.5 !text-xs"
                          title="Consulter l’entrée précédente de cet élément"
                        >
                          {showPrevious ? 'Masquer l’entrée précédente' : 'Entrée précédente'}
                        </button>
                      )}
                      <button
                        onClick={() => void regenElement(el)}
                        disabled={locked || busy !== null}
                        className="btn-secondary !py-1 !px-2.5 !text-xs"
                        title="Régénérer uniquement cet élément avec l’IA"
                      >
                        {busy === 'regen' ? 'Régénération…' : '↻ Régénérer'}
                      </button>
                      <button
                        onClick={() => void deleteElement(el)}
                        disabled={locked || busy !== null}
                        className="btn-secondary !py-1 !px-2.5 !text-xs !text-red-600 !border-red-200 hover:!bg-red-50"
                      >
                        Supprimer
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-2 text-sm font-semibold text-slate-900">{elementTitle(el)}</div>

                {isEditing ? (
                  <>
                    {renderForm(draft, (k, v) => setDraft((d) => ({ ...d, [k]: v })))}
                    <div className="mt-3 flex gap-2">
                      <button onClick={() => void saveEdit(el)} disabled={busy !== null} className="btn-primary !py-2 !px-4 !text-sm">
                        {busy === 'save' ? 'Enregistrement…' : 'Enregistrer (→ Validé)'}
                      </button>
                      <button onClick={() => setEditingId(null)} className="btn-secondary !py-2 !px-4 !text-sm">
                        Annuler
                      </button>
                      <button
                        onClick={() => void regenElement(el)}
                        disabled={busy !== null}
                        className="btn-secondary !py-2 !px-4 !text-sm"
                      >
                        ↻ Régénérer avec l’IA (→ À valider)
                      </button>
                    </div>
                  </>
                ) : (
                  renderFields(el.data)
                )}

                {showPrevious && el.previousData && (
                  <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                    <p className="text-xs font-semibold text-amber-800 mb-1">Entrée précédente</p>
                    {renderFields(el.previousData)}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
