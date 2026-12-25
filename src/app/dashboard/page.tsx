'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import DemandeForm from '@/components/DemandeForm';
import {
  ACTIVITIES,
  IMAGE_LABELS,
  MONTHS,
  SALES_STRUCTURES,
  SERVICE_TYPES,
  companyLanguageLabel,
  labelOf,
} from '@/lib/constants';

type User = { id: string; name: string; email: string; role: 'SUPER_ADMIN' | 'CONSULTANT' };

type ServiceItem = {
  id: string;
  order: number;
  description: string;
  serviceType: string;
  salesStructure?: string | null;
  coverageArea?: string | null;
  languages: string;
  activity: string;
  activeMonths?: string | null;
  extraContext?: string | null;
  extraDocPath?: string | null;
};

type CompanyImageItem = { id: string; path: string; label: string };
type SocialImageItem = { id: string; path: string };

type RequestItem = {
  id: string;
  companyName: string;
  languages: string;
  websiteUrl?: string | null;
  facebookUrl?: string | null;
  instagramUrl?: string | null;
  socialProofText?: string | null;
  status: 'NOUVEAU' | 'EN_COURS' | 'TRAITE';
  extraContext?: string | null;
  mainTypography?: string | null;
  secondaryTypography?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  logoPath?: string | null;
  extraDocPath?: string | null;
  createdAt: string;
  createdBy?: { name: string; email: string } | null;
  companyImages?: CompanyImageItem[];
  socialProofImages?: SocialImageItem[];
  services?: ServiceItem[];
};

function monthsLabel(csv?: string | null): string {
  if (!csv) return '—';
  return csv
    .split(',')
    .map((m) => labelOf(MONTHS, m.trim()))
    .join(', ');
}

export default function DashboardPage() {
  const router = useRouter();
  const [me, setMe] = useState<User | null>(null);
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'NOUVEAU' | 'EN_COURS' | 'TRAITE'>('ALL');
  const [openRequest, setOpenRequest] = useState<RequestItem | null>(null);

  async function load() {
    setLoading(true);
    const [meRes, reqRes] = await Promise.all([fetch('/api/auth/me'), fetch('/api/requests')]);
    const meData = await meRes.json().catch(() => ({}));
    const reqData = await reqRes.json().catch(() => ({}));
    setMe(meData.user || null);
    setRequests(reqData.requests || []);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  const stats = useMemo(
    () => ({
      NOUVEAU: requests.filter((r) => r.status === 'NOUVEAU').length,
      EN_COURS: requests.filter((r) => r.status === 'EN_COURS').length,
      TRAITE: requests.filter((r) => r.status === 'TRAITE').length,
    }),
    [requests],
  );

  const filtered = useMemo(
    () => (filter === 'ALL' ? requests : requests.filter((r) => r.status === filter)),
    [requests, filter],
  );

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  async function startWorkflow(id: string) {
    const res = await fetch(`/api/requests/${id}/workflow`, { method: 'POST' });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || 'Impossible de démarrer le traitement');
      return;
    }
    setOpenRequest(null);
    router.push(`/dashboard/requests/${id}`);
  }

  return (
    <main className="min-h-screen">
      <header className="bg-white/90 backdrop-blur border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-6 py-2.5 flex items-center justify-between gap-4">
          <div className="flex items-baseline gap-3 min-w-0">
            <p className="text-xs font-semibold text-indigo-600 tracking-wide shrink-0">MARKETING OS</p>
            <h1 className="text-lg font-semibold text-slate-900 truncate shrink-0 whitespace-nowrap">Accueil</h1>
            <p className="text-xs text-slate-500 truncate hidden md:block">Toutes les entreprises et l’étape de traitement marketing de chacune.</p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            {me?.role === 'SUPER_ADMIN' && (
              <a href="/admin/users" className="btn-secondary !py-1.5 !px-3 !text-sm">
                Gestion utilisateurs
              </a>
            )}
            <div className="text-xs text-slate-600 hidden sm:block">
              <span className="font-medium text-slate-800">{me?.name}</span>
              <span className="text-slate-400"> · </span>
              {me?.role === 'SUPER_ADMIN' ? 'Super admin' : 'Consultant'}
            </div>
            <button onClick={logout} className="btn-secondary !py-1.5 !px-3 !text-sm !bg-slate-900 !text-white !border-slate-900 hover:!bg-slate-800">
              Déconnexion
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-6 py-5 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <KpiCard label="Nouveau" value={stats.NOUVEAU} color="bg-amber-50 text-amber-800 border-amber-200" active={filter === 'NOUVEAU'} onClick={() => setFilter(filter === 'NOUVEAU' ? 'ALL' : 'NOUVEAU')} />
          <KpiCard label="En cours" value={stats.EN_COURS} color="bg-blue-50 text-blue-800 border-blue-200" active={filter === 'EN_COURS'} onClick={() => setFilter(filter === 'EN_COURS' ? 'ALL' : 'EN_COURS')} />
          <KpiCard label="Traité" value={stats.TRAITE} color="bg-emerald-50 text-emerald-800 border-emerald-200" active={filter === 'TRAITE'} onClick={() => setFilter(filter === 'TRAITE' ? 'ALL' : 'TRAITE')} />
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 bg-slate-50/60">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Entreprises</h2>
              <p className="text-sm text-slate-500">Cliquez sur “Ouvrir” pour voir l’entreprise et lancer son traitement.</p>
            </div>
            <div className="flex items-center gap-3">
              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value as 'ALL' | 'NOUVEAU' | 'EN_COURS' | 'TRAITE')}
                className="input-modern !w-auto !py-2.5 !pr-8"
              >
                <option value="ALL">Toutes les demandes</option>
                <option value="NOUVEAU">Nouveau</option>
                <option value="EN_COURS">En cours</option>
                <option value="TRAITE">Traité</option>
              </select>
              <button onClick={() => { setError(''); setShowModal(true); }} className="btn-primary">
                <span className="text-lg leading-none">+</span> Ajouter une demande
              </button>
            </div>
          </div>

          {loading ? (
            <div className="p-10 text-sm text-slate-500 text-center">Chargement des demandes...</div>
          ) : filtered.length === 0 ? (
            <div className="p-12 text-center">
              <div className="text-slate-800 font-medium">Aucune demande pour le moment</div>
              <p className="text-sm text-slate-500 mt-1">Ajoutez une première demande client pour démarrer le workflow.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-white text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-5 py-3.5 font-semibold">Compagnie</th>
                    <th className="text-left px-5 py-3.5 font-semibold">Langues</th>
                    <th className="text-left px-5 py-3.5 font-semibold">Services</th>
                    <th className="text-left px-5 py-3.5 font-semibold">Brand kit</th>
                    <th className="text-left px-5 py-3.5 font-semibold">Statut</th>
                    <th className="text-left px-5 py-3.5 font-semibold">Créée le</th>
                    <th className="text-left px-5 py-3.5 font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => (
                    <tr key={r.id} className="border-t border-slate-100 align-top hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-4">
                        <div className="font-semibold text-slate-900">{r.companyName}</div>
                        <div className="text-xs text-slate-500 mt-1 max-w-xs line-clamp-2">{r.extraContext || 'Aucun contexte ajouté'}</div>
                      </td>
                      <td className="px-5 py-4 text-slate-700 whitespace-nowrap">{companyLanguageLabel(r.languages)}</td>
                      <td className="px-5 py-4">
                        <div className="text-xs space-y-1 max-w-[240px]">
                          {r.services?.length ? (
                            r.services.map((s) => (
                              <div key={s.id} className="line-clamp-2">
                                <span className="font-medium text-slate-600">{s.order}.</span> {s.description}
                              </div>
                            ))
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-4 text-slate-700">
                        <div className="text-xs space-y-1.5">
                          <div><span className="text-slate-500">Typo :</span> {r.mainTypography || '—'}{r.secondaryTypography ? ` / ${r.secondaryTypography}` : ''}</div>
                          <div className="flex items-center gap-2">
                            <span className="text-slate-500">Couleurs :</span>
                            {r.primaryColor ? <span className="inline-block w-4 h-4 rounded border border-slate-300" style={{ backgroundColor: r.primaryColor }} title={r.primaryColor} /> : null}
                            {r.secondaryColor ? <span className="inline-block w-4 h-4 rounded border border-slate-300" style={{ backgroundColor: r.secondaryColor }} title={r.secondaryColor} /> : null}
                            {!r.primaryColor && !r.secondaryColor ? <span>—</span> : null}
                          </div>
                          <div className="flex gap-3">
                            {r.logoPath ? <a className="text-indigo-600 hover:underline font-medium" href={r.logoPath} target="_blank">Logo</a> : <span className="text-slate-400">Pas de logo</span>}
                            {r.extraDocPath ? <a className="text-indigo-600 hover:underline font-medium" href={r.extraDocPath} target="_blank">Document</a> : null}
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-4"><StatusBadge status={r.status} /></td>
                      <td className="px-5 py-4 text-slate-600 whitespace-nowrap">{new Date(r.createdAt).toLocaleDateString('fr-FR')}</td>
                      <td className="px-5 py-4">
                        <button
                          onClick={() => { setError(''); setOpenRequest(r); }}
                          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-700 transition-colors"
                        >
                          Ouvrir
                          <span aria-hidden="true">→</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* ============ MODAL : NOUVELLE DEMANDE (formulaire partagé) ============ */}
      {showModal && (
        <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[92vh] overflow-y-auto border border-slate-200">
            <div className="p-6 border-b border-slate-200 flex items-start justify-between gap-4 bg-gradient-to-r from-indigo-50 to-white rounded-t-3xl sticky top-0 z-10">
              <div>
                <p className="text-sm font-semibold text-indigo-600 mb-1">Nouvelle demande</p>
                <h3 className="text-2xl font-semibold text-slate-900">Informations client & brand kit</h3>
                <p className="text-sm text-slate-600 mt-1">Remplissez les informations ci-dessous pour créer une demande claire et exploitable par les agents IA.</p>
              </div>
              <button onClick={() => setShowModal(false)} className="w-10 h-10 rounded-full border border-slate-200 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-50 text-lg" aria-label="Fermer">✕</button>
            </div>

            <div className="p-6">
              <DemandeForm
                submitLabel="Créer la demande"
                onCancel={() => setShowModal(false)}
                onSuccess={async () => {
                  setShowModal(false);
                  await load();
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* ============ MODAL : DÉTAIL D'UNE DEMANDE ============ */}
      {openRequest && (
        <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto border border-slate-200">
            <div className="p-6 border-b border-slate-200 flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-indigo-600">Demande client</p>
                <h3 className="text-2xl font-semibold text-slate-900 mt-1">{openRequest.companyName}</h3>
                <p className="text-sm text-slate-500 mt-1">Reçue le {new Date(openRequest.createdAt).toLocaleDateString('fr-FR')}</p>
              </div>
              <button onClick={() => setOpenRequest(null)} className="w-10 h-10 rounded-full border border-slate-200 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-50 text-lg" aria-label="Fermer">✕</button>
            </div>
            <div className="p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <Info label="Langue(s)" value={companyLanguageLabel(openRequest.languages)} />
                <div>
                  <div className="text-slate-500 mb-1">Liens</div>
                  <div className="flex flex-wrap gap-3 text-sm">
                    {openRequest.websiteUrl ? <a href={openRequest.websiteUrl} target="_blank" className="text-indigo-600 hover:underline font-medium">Site web</a> : null}
                    {openRequest.facebookUrl ? <a href={openRequest.facebookUrl} target="_blank" className="text-indigo-600 hover:underline font-medium">Facebook</a> : null}
                    {openRequest.instagramUrl ? <a href={openRequest.instagramUrl} target="_blank" className="text-indigo-600 hover:underline font-medium">Instagram</a> : null}
                    {!openRequest.websiteUrl && !openRequest.facebookUrl && !openRequest.instagramUrl ? <span className="text-slate-700">—</span> : null}
                  </div>
                </div>
                <Info label="Typographie principale" value={openRequest.mainTypography || '—'} />
                <Info label="Typographie secondaire" value={openRequest.secondaryTypography || '—'} />
                <div>
                  <div className="text-slate-500 mb-1">Couleurs</div>
                  <div className="flex items-center gap-3">
                    {openRequest.primaryColor ? <span className="inline-flex items-center gap-2"><span className="w-5 h-5 rounded border" style={{ backgroundColor: openRequest.primaryColor }} />{openRequest.primaryColor}</span> : <span className="text-slate-700">—</span>}
                    {openRequest.secondaryColor ? <span className="inline-flex items-center gap-2"><span className="w-5 h-5 rounded border" style={{ backgroundColor: openRequest.secondaryColor }} />{openRequest.secondaryColor}</span> : null}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 mb-1">Statut</div>
                  <StatusBadge status={openRequest.status} />
                </div>
              </div>

              {openRequest.extraContext && (
                <div>
                  <div className="text-sm text-slate-500 mb-1">Contexte supplémentaire</div>
                  <div className="text-sm whitespace-pre-wrap leading-7 bg-slate-50 border border-slate-200 rounded-xl p-4 text-slate-700">
                    {openRequest.extraContext}
                  </div>
                </div>
              )}

              {/* Preuves sociales */}
              {(openRequest.socialProofText || (openRequest.socialProofImages?.length ?? 0) > 0) && (
                <div>
                  <div className="text-sm text-slate-500 mb-1">Preuves sociales</div>
                  {openRequest.socialProofText && (
                    <div className="text-sm whitespace-pre-wrap leading-7 bg-slate-50 border border-slate-200 rounded-xl p-4 text-slate-700">
                      {openRequest.socialProofText}
                    </div>
                  )}
                  {(openRequest.socialProofImages?.length ?? 0) > 0 && (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 mt-3">
                      {openRequest.socialProofImages!.map((img) => (
                        <a key={img.id} href={img.path} target="_blank">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={img.path} alt="Preuve sociale" className="w-full h-24 object-cover rounded-lg border border-slate-200 hover:opacity-90" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Images de l'entreprise */}
              {(openRequest.companyImages?.length ?? 0) > 0 && (
                <div>
                  <div className="text-sm text-slate-500 mb-2">Images de l’entreprise</div>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                    {openRequest.companyImages!.map((img) => (
                      <a key={img.id} href={img.path} target="_blank" className="relative block">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={img.path} alt="Image entreprise" className="w-full h-24 object-cover rounded-lg border border-slate-200 hover:opacity-90" />
                        <span className="absolute bottom-1 left-1 text-[10px] bg-slate-900/70 text-white px-1.5 py-0.5 rounded">
                          {labelOf(IMAGE_LABELS, img.label)}
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* Services */}
              {(openRequest.services?.length ?? 0) > 0 && (
                <div>
                  <div className="text-sm text-slate-500 mb-2">Services ({openRequest.services!.length})</div>
                  <div className="space-y-3">
                    {openRequest.services!.map((s) => (
                      <div key={s.id} className="border border-slate-200 rounded-xl p-4 bg-slate-50/60">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 font-semibold text-slate-900 text-sm">
                            <span className="w-6 h-6 rounded-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center">{s.order}</span>
                            Service {s.order}
                          </span>
                          <span className="text-xs px-2 py-0.5 rounded-full border bg-white text-slate-600 border-slate-200">
                            {labelOf(SERVICE_TYPES, s.serviceType)}
                          </span>
                        </div>
                        <p className="text-sm text-slate-700 mt-2 whitespace-pre-wrap leading-6">{s.description}</p>
                        <div className="mt-3 text-xs text-slate-600 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
                          <div><span className="text-slate-500">Structure de vente :</span> {s.salesStructure ? labelOf(SALES_STRUCTURES, s.salesStructure) : '—'}</div>
                          <div><span className="text-slate-500">Périmètre couvert :</span> {s.coverageArea || '—'}</div>
                          <div>
                            <span className="text-slate-500">Activité :</span> {labelOf(ACTIVITIES, s.activity)}
                            {s.activity === 'SAISONNIERE' && s.activeMonths ? ` (${monthsLabel(s.activeMonths)})` : ''}
                          </div>
                        </div>
                        {s.extraContext && (
                          <p className="text-xs text-slate-600 mt-2 whitespace-pre-wrap leading-5 bg-white border border-slate-200 rounded-lg p-2.5">{s.extraContext}</p>
                        )}
                        {s.extraDocPath && (
                          <a href={s.extraDocPath} target="_blank" className="text-xs text-indigo-600 hover:underline mt-2 inline-block">
                            Voir le document PDF du service
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-3 text-sm">
                {openRequest.logoPath && <a href={openRequest.logoPath} target="_blank" className="btn-secondary !py-2 !px-3">Voir le logo</a>}
                {openRequest.extraDocPath && <a href={openRequest.extraDocPath} target="_blank" className="btn-secondary !py-2 !px-3">Voir le document</a>}
              </div>

              {error && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>}

              <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 pt-5">
                <button onClick={() => setOpenRequest(null)} className="btn-secondary">
                  Annuler l’affichage
                </button>
                <button onClick={() => startWorkflow(openRequest.id)} className="btn-primary">
                  Traiter la demande
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function KpiCard({ label, value, color, active, onClick }: { label: string; value: number; color: string; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`text-left rounded-2xl border p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md ${color} ${active ? 'ring-2 ring-indigo-300' : ''}`}>
      <div className="text-sm font-medium opacity-90">{label}</div>
      <div className="text-3xl font-semibold mt-2">{value}</div>
      <div className="text-xs mt-2 opacity-75">{active ? 'Filtre actif (cliquer pour retirer)' : 'Cliquer pour filtrer'}</div>
    </button>
  );
}

function StatusBadge({ status }: { status: RequestItem['status'] }) {
  const map = {
    NOUVEAU: 'bg-amber-100 text-amber-800 border-amber-200',
    EN_COURS: 'bg-blue-100 text-blue-800 border-blue-200',
    TRAITE: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  } as const;
  const label = { NOUVEAU: 'Nouveau', EN_COURS: 'En cours', TRAITE: 'Traité' }[status];
  return <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium border ${map[status]}`}>{label}</span>;
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-slate-500 mb-1">{label}</div>
      <div className="text-slate-800 font-medium">{value}</div>
    </div>
  );
}
