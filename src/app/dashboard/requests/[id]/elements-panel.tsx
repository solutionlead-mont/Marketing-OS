'use client';

import { useCallback, useEffect, useState } from 'react';

type ObjectItemField = {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'select' | 'checkbox';
  options?: string[];
};

type ElementField = {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'list' | 'select' | 'file' | 'repeatable' | 'localized' | 'components' | 'variants' | 'objects' | 'numberedVariants';
  placeholder?: string;
  options?: string[];
  variantKind?: 'H' | 'B' | 'C';
  component?: { prefix: string };
  templateKeys?: string[];
  itemFields?: ObjectItemField[];
  visibleWhen?: { key: string; is: string };
};

type Obj = Record<string, unknown>;
type Draft = Record<string, unknown>;

type StructuredElement = {
  id: string;
  stableId: string;
  order: number;
  data: Obj;
  previousData: Obj | null;
  proposedData?: Obj | null;
  humanModified?: Record<string, true> | null;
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

const VARIANT_ELEMENTS = ['Accroche', 'Promesse', 'Garantie', 'Bonus', 'Lead magnet', 'Incitatif', 'Preuve', 'Appel à l’action'];
const VARIANT_ANGLES = ['Douleur', 'Résultat', 'Budget', 'Délai', 'Efforts', 'Différenciation', 'Preuve sociale'];
const HESITATIONS = ['Délai', 'Résultat', 'Budget', 'Efforts', 'Déclencheur', 'Aucune'];
const LABELS = ['[PROPOSITION]', '[CONFIRMÉ]', '[À CONFIRMER]', '[PUB-xx]'];

function displayValue(field: ElementField, value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  if (Array.isArray(value)) {
    const items = value.map((v) => (v && typeof v === 'object' ? JSON.stringify(v) : String(v).trim())).filter(Boolean);
    return items.length ? (field.type === 'repeatable' ? items.join(' | ') : items.join(', ')) : '—';
  }
  if (value && typeof value === 'object') return JSON.stringify(value, null, 2);
  return String(value);
}

function dataToDraft(fields: ElementField[], data: Obj): Draft {
  const draft: Draft = {};
  for (const f of fields) {
    const v = data[f.key];
    draft[f.key] = f.type === 'repeatable' || f.type === 'list'
      ? (Array.isArray(v) ? v.map(String) : [])
      : f.type === 'localized' || f.type === 'components' || f.type === 'variants' || f.type === 'objects' || f.type === 'numberedVariants'
        ? (v === undefined || v === null ? (f.type === 'localized' ? {} : []) : v)
        : v === undefined || v === null ? '' : String(v);
  }
  return draft;
}

function draftToData(fields: ElementField[], draft: Draft): Obj {
  const data: Obj = {};
  for (const f of fields) {
    const v = draft[f.key];
    if (f.type === 'repeatable' || f.type === 'list') {
      const list = (Array.isArray(v) ? v : []).map((x) => String(x).trim()).filter(Boolean);
      if (list.length) data[f.key] = list;
      continue;
    }
    if (f.type === 'localized' || f.type === 'components' || f.type === 'variants' || f.type === 'objects' || f.type === 'numberedVariants') {
      if (f.type === 'localized' && v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v as Obj).length) {
        data[f.key] = v;
      } else if ((f.type === 'components' || f.type === 'variants' || f.type === 'objects' || f.type === 'numberedVariants') && Array.isArray(v) && v.length) {
        data[f.key] = v;
      }
      continue;
    }
    const raw = typeof v === 'string' ? v.trim() : '';
    if (!raw) continue;
    data[f.key] = raw;
  }
  return data;
}

function elementTitle(el: StructuredElement): string {
  const d = el.data;
  const loc = d.textesParLangue && typeof d.textesParLangue === 'object' && !Array.isArray(d.textesParLangue)
    ? (d.textesParLangue as Obj) : null;
  const first = loc ? (loc.Français || loc.Anglais || Object.values(loc)[0]) : null;
  const nom = first && typeof first === 'object' && !Array.isArray(first) ? (first as Obj).nomOffre : null;
  const t = (Array.isArray(nom) ? nom[0] : nom) ||
    (d.codeArchitecture ? `${d.codeArchitecture} · ${d.type || 'Architecture'}` : '') ||
    d.numeroOffre || d.messageGlobal || d.nom || d.titre || d.probleme || d.headlineOptin || d.statement ||
    (el.stableId.startsWith('O-') && Array.isArray(d.avatarsCibles) ? `Offre pour ${(d.avatarsCibles as string[]).join(', ')}` : '') ||
    (d.offreCible ? `Capture ${d.offreCible}` : '') ||
    (d.avatarCible ? `Offre pour ${d.avatarCible}` : '');
  return typeof t === 'string' && t.trim() ? t.trim().replace(/\s+/g, ' ').slice(0, 90) : el.stableId;
}

function isFieldVisible(field: ElementField, data: Obj): boolean {
  if (!field.visibleWhen) return true;
  const v = data[field.visibleWhen.key];
  return String(v) === field.visibleWhen.is;
}

function renderStructuredReadonly(field: ElementField, value: unknown) {
  if (field.type === 'localized') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return displayValue(field, value);
    return (
      <div className="space-y-2">
        {Object.entries(value as Obj).map(([lang, inner]) => (
          <div key={lang} className="rounded-lg border border-slate-200 bg-white p-2.5">
            <p className="text-xs font-semibold text-indigo-700 mb-1">{lang}</p>
            {inner && typeof inner === 'object' && !Array.isArray(inner) ? (
              <div className="space-y-1">
                {Object.entries(inner as Obj).map(([k, v]) => (
                  <p key={k} className="text-xs text-slate-700 whitespace-pre-wrap">
                    <span className="font-medium text-slate-500">{k} : </span>
                    {Array.isArray(v) ? (v as unknown[]).join(' | ') : String(v ?? '')}
                  </p>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-700 whitespace-pre-wrap">{String(inner ?? '')}</p>
            )}
          </div>
        ))}
      </div>
    );
  }
  if (field.type === 'objects') {
    if (!Array.isArray(value) || !value.length) return '—';
    return (
      <ul className="space-y-2">
        {(value as Obj[]).map((item, i) => (
          <li key={i} className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-700 space-y-0.5">
            <div className="flex flex-wrap gap-2 font-semibold text-indigo-700">
              {item.langue ? <span>{String(item.langue)}</span> : null}
              {item.champ ? <span>{String(item.champ)}</span> : null}
              {item.texte ? <span className="font-normal text-slate-800">{String(item.texte)}</span> : null}
            </div>
            {Object.entries(item).filter(([k]) => !['langue', 'champ', 'texte'].includes(k)).map(([k, v]) => (
              <p key={k} className="whitespace-pre-wrap">
                <span className="font-medium text-slate-500">{k} : </span>
                {typeof v === 'boolean' ? (v ? 'Oui' : 'Non') : Array.isArray(v) ? v.join(' | ') : String(v ?? '')}
              </p>
            ))}
          </li>
        ))}
      </ul>
    );
  }
  if (field.type === 'numberedVariants') {
    if (!Array.isArray(value) || !value.length) return '—';
    return (
      <ul className="space-y-1.5">
        {(value as Obj[]).map((item, i) => (
          <li key={i} className="rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-700">
            <span className="font-mono font-semibold text-indigo-700">{String(item.numero || '')} : </span>
            <span className="whitespace-pre-wrap">{String(item.texte || '')}</span>
            {item.difference ? <p className="text-[11px] text-slate-400">{String(item.difference)}</p> : null}
          </li>
        ))}
      </ul>
    );
  }
  if (field.type === 'components' || field.type === 'variants') {
    if (!Array.isArray(value) || !value.length) return '—';
    return (
      <ul className="space-y-2">
        {(value as Obj[]).map((item, i) => (
          <li key={i} className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-700 space-y-0.5">
            <div className="flex flex-wrap gap-2 font-semibold text-indigo-700">
              <span>{String(item.code || '')}</span>
              {item.label ? <span className="font-normal text-slate-500">{String(item.label)}</span> : null}
              {item.hesitation ? <span className="font-normal text-slate-500">Hésitation : {String(item.hesitation)}</span> : null}
              {item.elementTeste ? <span className="font-normal text-slate-500">Élément : {String(item.elementTeste)}</span> : null}
              {item.angle ? <span className="font-normal text-slate-500">Angle : {String(item.angle)}</span> : null}
            </div>
            {Object.entries(item).filter(([k]) => !['code', 'label', 'hesitation', 'elementTeste', 'angle'].includes(k)).map(([k, v]) => (
              <p key={k} className="whitespace-pre-wrap"><span className="font-medium text-slate-500">{k} : </span>{Array.isArray(v) ? v.join(' ; ') : String(v ?? '')}</p>
            ))}
          </li>
        ))}
      </ul>
    );
  }
  return displayValue(field, value);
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
  title?: string;
  subtitle?: string;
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
  const [viewingProposalId, setViewingProposalId] = useState<string | null>(null);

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
    setViewingProposalId(null);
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

  /** + HOOK / + BODY / + CTA (protocole Rédactions : numéro suivant, sans toucher aux autres). */
  async function requestNumberedVariant(elementId: string, kind: 'hook' | 'body' | 'cta') {
    setBusy('save');
    setError('');
    try {
      const res = await fetch(`/api/requests/${requestId}/redactions-variants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'add', elementId, kind }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Ajout impossible');
        return;
      }
      await load();
      const el = (await (await fetch(`/api/requests/${requestId}/workflow/${stepKey}/elements`)).json().catch(() => ({}))).elements?.find((e: StructuredElement) => e.id === elementId);
      if (el) { setEditingId(el.id); setDraft(dataToDraft(fields, el.data)); }
      onChanged([]);
    } finally {
      setBusy(null);
    }
  }

  /** Suppression d'un hook / body / CTA numéroté (au moins 1 de chaque ; remplacement si actif). */
  async function requestDeleteNumberedVariant(
    elementId: string,
    kind: 'hook' | 'body' | 'cta',
    numero: string,
    replacement?: string,
  ) {
    setBusy('save');
    setError('');
    try {
      const res = await fetch(`/api/requests/${requestId}/redactions-variants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete', elementId, kind, numero, ...(replacement ? { replacement } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && Array.isArray(data.choices) && data.choices.length) {
        const chosen = window.prompt(
          `« ${numero} » est actif : quel numéro le remplace ? (${data.choices.join(', ')})`,
          String(data.choices[0]),
        );
        if (chosen === null) return;
        setBusy(null);
        return requestDeleteNumberedVariant(elementId, kind, numero, chosen);
      }
      if (!res.ok) {
        setError(data.error || 'Suppression impossible');
        return;
      }
      await load();
      const el = (await (await fetch(`/api/requests/${requestId}/workflow/${stepKey}/elements`)).json().catch(() => ({}))).elements?.find((e: StructuredElement) => e.id === elementId);
      if (el) { setEditingId(el.id); setDraft(dataToDraft(fields, el.data)); }
      onChanged([]);
    } finally {
      setBusy(null);
    }
  }

  function startEdit(el: StructuredElement) {
    setEditingId(el.id);
    setDraft(dataToDraft(fields, el.data));
    setViewingPreviousId(null);
    setViewingProposalId(null);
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

  async function uploadFile(file: File | undefined, onChange: (k: string, v: unknown) => void, key: string) {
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

  const renderFields = (values: Obj, readOnly = true) => (
    <dl className="mt-3 space-y-2">
      {fields.filter((f) => isFieldVisible(f, values)).map((f) => {
        const v = values[f.key];
        if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return null;
        return (
          <div key={f.key} className="grid grid-cols-1 sm:grid-cols-[160px_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-sm">
            <dt className="text-slate-500 font-medium">{f.label}</dt>
            <dd className={`min-w-0 break-words text-slate-800 ${['textarea', 'repeatable', 'localized', 'components', 'variants', 'objects', 'numberedVariants'].includes(f.type) ? 'whitespace-pre-wrap' : ''}`}>
              {f.type === 'file' && typeof v === 'string' && v ? (
                <a href={v} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline">Voir le document PDF</a>
              ) : f.type === 'repeatable' && Array.isArray(v) ? (
                <ul className="list-disc pl-4 space-y-1">{(v as unknown[]).map((item, i) => <li key={i}>{String(item)}</li>)}</ul>
              ) : ['localized', 'components', 'variants', 'objects', 'numberedVariants'].includes(f.type) ? (
                renderStructuredReadonly(f, v)
              ) : (
                displayValue(f, v)
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );

  /** Éditeur des champs structurés (localized / composants / variantes). */
  const renderStructuredForm = (
    f: ElementField,
    values: Draft,
    onChange: (k: string, v: unknown) => void,
    editingElementId?: string,
  ) => {
    const raw = values[f.key];
    if (f.type === 'numberedVariants') {
      const list: Obj[] = Array.isArray(raw) ? (raw as Obj[]) : [];
      const kind = f.variantKind === 'H' ? 'hook' : f.variantKind === 'B' ? 'body' : 'cta';
      const label = kind === 'hook' ? 'HOOK' : kind === 'body' ? 'BODY' : 'CTA';
      const updateItem = (i: number, patch: Obj) =>
        onChange(f.key, list.map((item, j) => (j === i ? { ...item, ...patch } : item)));
      return (
        <div className="space-y-2">
          {list.map((item, i) => (
            <div key={String(item.numero || i)} className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-indigo-700 font-mono">{String(item.numero || `#${i + 1}`)}</span>
                {editingElementId && kind && list.length > 1 && (
                  <button
                    type="button"
                    disabled={busy !== null}
                    title={`Supprimer ${String(item.numero || '')}`}
                    onClick={() => void requestDeleteNumberedVariant(editingElementId, kind, String(item.numero || ''))}
                    className="text-xs text-red-600 hover:underline disabled:opacity-50"
                  >
                    Supprimer
                  </button>
                )}
              </div>
              <label className="field-label !text-xs">Texte</label>
              <textarea
                className="input-modern !min-h-[60px] !text-xs"
                value={String(item.texte || '')}
                onChange={(e) => updateItem(i, { texte: e.target.value })}
              />
              {item.difference !== undefined && (
                <>
                  <label className="field-label !text-xs">Différence</label>
                  <input className="input-modern !text-xs" value={String(item.difference || '')} onChange={(e) => updateItem(i, { difference: e.target.value })} />
                </>
              )}
            </div>
          ))}
          {editingElementId && kind && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void requestNumberedVariant(editingElementId, kind)}
              className="btn-secondary !py-1 !px-2.5 !text-xs"
            >
              + {label}
            </button>
          )}
        </div>
      );
    }
    if (f.type === 'localized') {
      const obj: Obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Obj) : {};
      const langs = Object.keys(obj).length ? Object.keys(obj) : ['Français'];
      return (
        <div className="space-y-3">
          {langs.map((lang) => {
            const inner: Obj = obj[lang] && typeof obj[lang] === 'object' && !Array.isArray(obj[lang]) ? (obj[lang] as Obj) : {};
            const updateInner = (key: string, val: unknown) =>
              onChange(f.key, { ...obj, [lang]: { ...inner, [key]: val } });
            return (
              <div key={lang} className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                <p className="text-xs font-semibold text-indigo-700">{lang}</p>
                {Object.keys(inner).length === 0 && !obj[lang] ? <p className="text-[11px] text-slate-400">Champs vides</p> : null}
                {Object.keys(inner).map((k) =>
                  Array.isArray(inner[k]) ? (
                    <div key={k}>
                      <label className="field-label !text-xs">{k} (1 par ligne)</label>
                      <textarea
                        className="input-modern !min-h-[70px] !text-xs"
                        value={(inner[k] as unknown[]).map(String).join('\n')}
                        onChange={(e) => updateInner(k, e.target.value.split('\n').map((s) => s.trim()).filter(Boolean))}
                      />
                    </div>
                  ) : (
                    <div key={k}>
                      <label className="field-label !text-xs">{k}</label>
                      <textarea
                        className="input-modern !min-h-[70px] !text-xs"
                        value={String(inner[k] ?? '')}
                        onChange={(e) => updateInner(k, e.target.value)}
                      />
                    </div>
                  ),
                )}
              </div>
            );
          })}
        </div>
      );
    }

    if (f.type === 'objects') {
      const list: Obj[] = Array.isArray(raw) ? (raw as Obj[]) : [];
      const itemFields = f.itemFields || [];
      const updateItem = (i: number, patch: Obj) =>
        onChange(f.key, list.map((item, j) => (j === i ? { ...item, ...patch } : item)));
      const removeItem = (i: number) => onChange(f.key, list.filter((_, j) => j !== i));
      return (
        <div className="space-y-2">
          {list.map((item, i) => (
            <div key={i} className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-indigo-700">
                  {String(item.langue || item.champ || item.texte || '').slice(0, 60) || `#${i + 1}`}
                </span>
                <button type="button" onClick={() => removeItem(i)} className="text-xs text-red-600 hover:underline">Supprimer</button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {itemFields.map((sub) => {
                  const rawVal = item[sub.key];
                  const strVal = Array.isArray(rawVal) ? rawVal.map(String).join(' | ') : rawVal === undefined || rawVal === null ? '' : String(rawVal);
                  const setVal = (v: unknown) => updateItem(i, { [sub.key]: sub.key === 'options' ? (String(v).split('|').map((s) => s.trim()).filter(Boolean)) : v });
                  if (sub.type === 'checkbox') {
                    return (
                      <label key={sub.key} className="flex items-center gap-2 text-xs text-slate-700">
                        <input type="checkbox" checked={rawVal === true} onChange={(e) => setVal(e.target.checked)} />
                        {sub.label}
                      </label>
                    );
                  }
                  if (sub.type === 'select') {
                    return (
                      <div key={sub.key}>
                        <label className="field-label !text-xs">{sub.label}</label>
                        <select className="input-modern !text-xs" value={strVal} onChange={(e) => setVal(e.target.value)}>
                          <option value="">— Choisir —</option>
                          {(sub.options || []).map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                        </select>
                      </div>
                    );
                  }
                  return (
                    <div key={sub.key}>
                      <label className="field-label !text-xs">{sub.label}</label>
                      {sub.type === 'textarea' ? (
                        <textarea className="input-modern !min-h-[60px] !text-xs" value={strVal} onChange={(e) => setVal(e.target.value)} />
                      ) : (
                        <input className="input-modern !text-xs" value={strVal} onChange={(e) => setVal(e.target.value)} />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          <button
            type="button"
            onClick={() => {
              const blank: Obj = {};
              for (const sub of itemFields) {
                blank[sub.key] = sub.type === 'checkbox' ? false : '';
              }
              onChange(f.key, [...list, blank]);
            }}
            className="btn-secondary !py-1 !px-2.5 !text-xs"
          >
            + Ajouter une entrée
          </button>
        </div>
      );
    }

    const list: Obj[] = Array.isArray(raw) ? (raw as Obj[]) : [];
    const prefix = f.component?.prefix || 'VA';
    const updateItem = (i: number, patch: Obj) =>
      onChange(f.key, list.map((item, j) => (j === i ? { ...item, ...patch } : item)));
    const removeItem = (i: number) => onChange(f.key, list.filter((_, j) => j !== i));
    const nextCode = () => `${prefix}-${String(list.length + 1).padStart(3, '0')}`;

    const testedElements = new Set(list.map((x) => String(x.elementTeste || '')));
    const testedAngles = new Set(list.map((x) => String(x.angle || '')));
    const nextElement = VARIANT_ELEMENTS.find((e) => !testedElements.has(e)) || VARIANT_ELEMENTS[0];
    const nextAngle = VARIANT_ANGLES.find((a) => !testedAngles.has(a)) || VARIANT_ANGLES[0];

    return (
      <div className="space-y-2">
        {list.map((item, i) => (
          <div key={i} className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-indigo-700 font-mono">{String(item.code || `${prefix}-${i + 1}`)}</span>
              <button type="button" onClick={() => removeItem(i)} className="text-xs text-red-600 hover:underline">Supprimer</button>
            </div>
            {f.type === 'components' ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="field-label !text-xs">Hésitation liée</label>
                    <select className="input-modern !text-xs" value={String(item.hesitation || '')} onChange={(e) => updateItem(i, { hesitation: e.target.value })}>
                      <option value="">— Choisir —</option>
                      {HESITATIONS.map((h) => <option key={h} value={h}>{h}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="field-label !text-xs">Étiquette</label>
                    <select className="input-modern !text-xs" value={String(item.label || '')} onChange={(e) => updateItem(i, { label: e.target.value })}>
                      <option value="">— Choisir —</option>
                      {LABELS.map((l) => <option key={l} value={l}>{l}</option>)}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="field-label !text-xs">Texte du composant</label>
                  <textarea className="input-modern !min-h-[70px] !text-xs" value={String(item.texte || '')} onChange={(e) => updateItem(i, { texte: e.target.value })} />
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="field-label !text-xs">Langue</label>
                    <select className="input-modern !text-xs" value={String(item.langue || 'Français')} onChange={(e) => updateItem(i, { langue: e.target.value })}>
                      <option value="Français">Français</option>
                      <option value="Anglais">Anglais</option>
                    </select>
                  </div>
                  <div>
                    <label className="field-label !text-xs">Élément testé (1 seul)</label>
                    <select className="input-modern !text-xs" value={String(item.elementTeste || '')} onChange={(e) => updateItem(i, { elementTeste: e.target.value })}>
                      <option value="">— Choisir —</option>
                      {VARIANT_ELEMENTS.map((e) => <option key={e} value={e}>{e}{testedElements.has(e) && String(item.elementTeste) !== e ? ' (déjà testé)' : ''}</option>)}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="field-label !text-xs">Angle</label>
                  <select className="input-modern !text-xs" value={String(item.angle || '')} onChange={(e) => updateItem(i, { angle: e.target.value })}>
                    <option value="">— Choisir —</option>
                    {VARIANT_ANGLES.map((a) => <option key={a} value={a}>{a}{testedAngles.has(a) && String(item.angle) !== a ? ' (déjà testé)' : ''}</option>)}
                  </select>
                </div>
                {(['versionTemoins', 'nouvelleVersion', 'texteComplet', 'hypothese'] as const).map((k) => (
                  <div key={k}>
                    <label className="field-label !text-xs">{k === 'versionTemoins' ? 'Version témoin de cet élément' : k === 'nouvelleVersion' ? 'Nouvelle version' : k === 'texteComplet' ? 'Texte complet' : 'Hypothèse (« Nous pensons que… parce que… »)'}</label>
                    <textarea className="input-modern !min-h-[60px] !text-xs" value={String(item[k] || '')} onChange={(e) => updateItem(i, { [k]: e.target.value })} />
                  </div>
                ))}
              </>
            )}
          </div>
        ))}
        <button
          type="button"
          onClick={() => onChange(f.key, [
            ...list,
            f.type === 'components'
              ? { code: nextCode(), hesitation: '', label: '[PROPOSITION]', texte: '' }
              : { code: nextCode(), langue: 'Français', elementTeste: nextElement, angle: nextAngle, versionTemoins: '', nouvelleVersion: '', texteComplet: '', hypothese: '' },
          ])}
          className="btn-secondary !py-1 !px-2.5 !text-xs"
        >
          + {f.type === 'variants' ? 'Ajouter une variante sur un élément / angle non testé' : `Ajouter un composant ${prefix}`}
        </button>
      </div>
    );
  };

  const renderForm = (values: Draft, onChange: (k: string, v: unknown) => void) => (
    <div className="mt-3 space-y-3">
      {fields.filter((f) => isFieldVisible(f, values)).map((f) => {
        const current = values[f.key];
        if (['localized', 'components', 'variants', 'objects', 'numberedVariants'].includes(f.type)) {
          return (
            <div key={f.key}>
              <label className="field-label">{f.label}</label>
              {renderStructuredForm(f, values, onChange, editingId || undefined)}
            </div>
          );
        }
        if (f.type === 'repeatable') {
          const items = Array.isArray(current) ? current.map(String) : [];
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
                  <a href={current} target="_blank" rel="noreferrer" className="text-xs text-indigo-600 hover:underline">Voir le PDF joint</a>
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
    <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{title || 'Éléments structurés'}</h3>
          <p className="text-sm text-slate-500">
            {subtitle || (
              <>
                Chaque élément a un ID stable ({stepKey === 'offres' ? 'O-01, O-02… (OF-001…)' : stepKey === 'captures' ? 'CAP-01, CAP-02…' : stepKey === 'profile' ? 'AV-01, AV-02…' : 'AD-01, AD-02…'}) pour la traçabilité. Régénérer un élément ne touche pas aux autres.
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
          <p className="text-sm text-slate-500">Aucun élément pour l’instant. Générez cette étape avec l’IA ou ajoutez un élément manuellement.</p>
        ) : (
          elements.map((el) => {
            const status = STATUS_LABELS[el.status] || STATUS_LABELS.A_VALIDER;
            const isEditing = editingId === el.id;
            const showPrevious = viewingPreviousId === el.id && !!el.previousData;
            const showProposal = viewingProposalId === el.id && !!el.proposedData;
            const prudence = typeof el.data.avertissementConfiance === 'string' && el.data.avertissementConfiance.includes('[À TESTER AVEC PRUDENCE]');
            const modifiedKeys = el.humanModified ? Object.keys(el.humanModified) : [];
            return (
              <div key={el.id} className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-indigo-100 text-indigo-800 border border-indigo-200 font-mono">
                      {el.stableId}{typeof el.data.numeroOffre === 'string' ? ` · ${el.data.numeroOffre}` : ''}
                    </span>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${status.cls}`}>{status.label}</span>
                    <span className="text-[11px] text-slate-400">{SOURCE_LABELS[el.source] || el.source}</span>
                    {modifiedKeys.length > 0 && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200" title={`Champs protégés : ${modifiedKeys.join(', ')}`}>
                        {modifiedKeys.length} champ(s) modifié(s) à la main — protégés
                      </span>
                    )}
                    {prudence && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">[À TESTER AVEC PRUDENCE]</span>
                    )}
                  </div>
                  {!isEditing && (
                    <div className="flex flex-wrap gap-1.5">
                      <button onClick={() => startEdit(el)} disabled={locked || busy !== null} className="btn-secondary !py-1 !px-2.5 !text-xs">Modifier</button>
                      {el.previousData && (
                        <button
                          onClick={() => { setViewingPreviousId(showPrevious ? null : el.id); setViewingProposalId(null); }}
                          className="btn-secondary !py-1 !px-2.5 !text-xs"
                          title="Consulter l’entrée précédente de cet élément"
                        >
                          {showPrevious ? 'Masquer l’entrée précédente' : 'Entrée précédente'}
                        </button>
                      )}
                      {el.proposedData && (
                        <button
                          onClick={() => { setViewingProposalId(showProposal ? null : el.id); setViewingPreviousId(null); }}
                          className="btn-secondary !py-1 !px-2.5 !text-xs !text-amber-800"
                          title="Consulter la proposition IA non appliquée sur vos champs modifiés"
                        >
                          {showProposal ? 'Masquer la proposition IA' : 'Proposition IA'}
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
                      <button onClick={() => setEditingId(null)} className="btn-secondary !py-2 !px-4 !text-sm">Annuler</button>
                      <button onClick={() => void regenElement(el)} disabled={busy !== null} className="btn-secondary !py-2 !px-4 !text-sm">
                        ↻ Régénérer avec l’IA (→ À valider)
                      </button>
                    </div>
                  </>
                ) : (
                  renderFields(el.data)
                )}

                {showPrevious && el.previousData && (
                  <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                    <p className="text-xs font-semibold text-amber-800 mb-1">Ancienne version (avant modification / régénération)</p>
                    {renderFields(el.previousData)}
                  </div>
                )}
                {showProposal && el.proposedData && (
                  <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50/70 p-3">
                    <p className="text-xs font-semibold text-sky-800 mb-1">Nouvelle proposition IA (vos champs modifiés à la main ont été conservés)</p>
                    <dl className="space-y-2">
                      {Object.entries(el.proposedData).map(([k, v]) => (
                        <div key={k} className="grid grid-cols-1 sm:grid-cols-[160px_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-xs">
                          <dt className="font-medium text-slate-500">{k}</dt>
                          <dd className="min-w-0 break-words text-slate-800 whitespace-pre-wrap">{displayValue({ key: k, label: k, type: 'text' }, v)}</dd>
                        </div>
                      ))}
                    </dl>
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
