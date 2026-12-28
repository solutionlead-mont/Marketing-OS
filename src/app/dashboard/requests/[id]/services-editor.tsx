'use client';

import { useState } from 'react';
import { SERVICE_TYPES, labelOf } from '@/lib/constants';

export type EditableService = {
  id: string;
  order: number;
  description: string;
  serviceType: string;
  coverageArea?: string | null;
  extraContext?: string | null;
};

type Props<T extends EditableService> = {
  requestId: string;
  services: T[];
  disabled?: boolean;
  onSaved: (services: T[]) => void;
};

/** Liste des services de la demande, modifiable pour compléter les zones avant une étude. */
export default function ServicesEditor<T extends EditableService>({ requestId, services, disabled, onSaved }: Props<T>) {
  const [draft, setDraft] = useState<T[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const change = (id: string, patch: Partial<EditableService>) =>
    setDraft((prev) => prev && prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  async function save() {
    if (!draft) return;
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`/api/requests/${requestId}/services`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          services: draft.map(({ id, description, serviceType, coverageArea, extraContext }) => ({
            id,
            description,
            serviceType,
            coverageArea,
            extraContext,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Enregistrement impossible');
        return;
      }
      onSaved(data.services);
      setDraft(null);
    } catch {
      setError('Enregistrement impossible : vérifiez votre connexion.');
    } finally {
      setSaving(false);
    }
  }

  if (!draft) {
    return (
      <div>
        <p className="text-slate-500 mb-1">Services :</p>
        <ul className="space-y-1.5">
          {services.map((s) => (
            <li key={s.id} className="bg-white border border-slate-200 rounded-lg p-2.5 text-xs leading-5">
              <span className="font-semibold text-slate-800">{s.order}. {labelOf(SERVICE_TYPES, s.serviceType)}</span>
              <p className="text-slate-600 mt-0.5">{s.description}</p>
              <p className="text-slate-500 mt-0.5">Zones : {s.coverageArea || 'à préciser'}</p>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => setDraft(services)}
          disabled={disabled}
          className="btn-secondary !py-2 !px-3 !text-xs mt-2"
        >
          Modifier les services et les zones
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {draft.map((s) => (
        <fieldset key={s.id} disabled={saving} className="bg-white border border-slate-200 rounded-lg p-3 space-y-2">
          <legend className="text-xs font-semibold text-slate-800 px-1">Service {s.order}</legend>
          <label className="block">
            <span className="field-label">Description</span>
            <textarea
              className="input-modern !min-h-[80px]"
              value={s.description}
              onChange={(e) => change(s.id, { description: e.target.value })}
            />
          </label>
          <label className="block">
            <span className="field-label">Type de service</span>
            <select
              className="input-modern"
              value={s.serviceType}
              onChange={(e) => change(s.id, { serviceType: e.target.value })}
            >
              {SERVICE_TYPES.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="field-label">Zones</span>
            <textarea
              className="input-modern !min-h-[60px]"
              maxLength={300}
              value={s.coverageArea || ''}
              onChange={(e) => change(s.id, { coverageArea: e.target.value })}
              placeholder="Ex : principale : Montréal ; secondaires : Laval, Rive-Sud ; non couvertes : Québec"
            />
          </label>
          <label className="block">
            <span className="field-label">Contexte supplémentaire</span>
            <textarea
              className="input-modern !min-h-[60px]"
              value={s.extraContext || ''}
              onChange={(e) => change(s.id, { extraContext: e.target.value })}
              placeholder="Ex : prix, délais, clientèle visée"
            />
          </label>
        </fieldset>
      ))}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void save()} disabled={saving} className="btn-primary !py-2 !px-3 !text-xs">
          {saving ? 'Enregistrement...' : 'Enregistrer'}
        </button>
        <button
          type="button"
          onClick={() => { setDraft(null); setError(''); }}
          disabled={saving}
          className="btn-secondary !py-2 !px-3 !text-xs"
        >
          Annuler
        </button>
      </div>
      <p className="text-xs text-slate-500">Relancez ensuite l’étude client pour tenir compte des changements.</p>
    </div>
  );
}
