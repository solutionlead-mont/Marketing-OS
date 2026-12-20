'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';

type User = { id: string; name: string; email: string; role: 'SUPER_ADMIN' | 'CONSULTANT' };
type RequestItem = {
  id: string;
  companyName: string;
  contactPhone?: string | null;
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
  createdAt: string;
  createdBy?: { name: string; email: string } | null;
};

const emptyForm = {
  companyName: '',
  service: '',
  region: '',
  extraContext: '',
  mainTypography: '',
  secondaryTypography: '',
  primaryColor: '',
  secondaryColor: '',
  logoPath: '',
  extraDocPath: '',
};

export default function DashboardPage() {
  const router = useRouter();
  const [me, setMe] = useState<User | null>(null);
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ ...emptyForm });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'NOUVEAU' | 'EN_COURS' | 'TRAITE'>('ALL');
  const [uploading, setUploading] = useState<'logo' | 'doc' | null>(null);
  const [openRequest, setOpenRequest] = useState<RequestItem | null>(null);
  const [logoName, setLogoName] = useState('');
  const [docName, setDocName] = useState('');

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

  async function uploadFile(file: File, folder: string) {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('folder', folder);
    const res = await fetch('/api/upload', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Upload échoué');
    return data.path as string;
  }

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    const res = await fetch('/api/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setError(data.error || 'Erreur lors de la création');
      return;
    }
    setShowModal(false);
    setForm({ ...emptyForm });
    setLogoName('');
    setDocName('');
    await load();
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
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-indigo-600 tracking-wide">MARKETING OS</p>
            <h1 className="text-2xl font-semibold text-slate-900">Tableau de bord</h1>
            <p className="text-sm text-slate-500 mt-0.5">Suivez les demandes clients et lancez le traitement marketing.</p>
          </div>
          <div className="flex items-center gap-3">
            {me?.role === 'SUPER_ADMIN' && (
              <a href="/admin/users" className="btn-secondary !py-2.5 !px-4">
                Gestion utilisateurs
              </a>
            )}
            <div className="text-sm text-slate-600 hidden sm:block">
              <span className="font-medium text-slate-800">{me?.name}</span>
              <span className="text-slate-400"> · </span>
              {me?.role === 'SUPER_ADMIN' ? 'Super admin' : 'Consultant'}
            </div>
            <button onClick={logout} className="btn-secondary !py-2.5 !px-4 !bg-slate-900 !text-white !border-slate-900 hover:!bg-slate-800">
              Déconnexion
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-6 py-8 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <KpiCard label="Nouveau" value={stats.NOUVEAU} color="bg-amber-50 text-amber-800 border-amber-200" active={filter === 'NOUVEAU'} onClick={() => setFilter(filter === 'NOUVEAU' ? 'ALL' : 'NOUVEAU')} />
          <KpiCard label="En cours" value={stats.EN_COURS} color="bg-blue-50 text-blue-800 border-blue-200" active={filter === 'EN_COURS'} onClick={() => setFilter(filter === 'EN_COURS' ? 'ALL' : 'EN_COURS')} />
          <KpiCard label="Traité" value={stats.TRAITE} color="bg-emerald-50 text-emerald-800 border-emerald-200" active={filter === 'TRAITE'} onClick={() => setFilter(filter === 'TRAITE' ? 'ALL' : 'TRAITE')} />
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 bg-slate-50/60">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Demandes marketing</h2>
              <p className="text-sm text-slate-500">Cliquez sur “Ouvrir” pour voir la demande et lancer le traitement.</p>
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
                    <th className="text-left px-5 py-3.5 font-semibold">Service</th>
                    <th className="text-left px-5 py-3.5 font-semibold">Région</th>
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
                      <td className="px-5 py-4 text-slate-700">{r.service}</td>
                      <td className="px-5 py-4 text-slate-700">{r.region}</td>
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

      {showModal && (
        <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[92vh] overflow-y-auto border border-slate-200">
            <div className="p-6 border-b border-slate-200 flex items-start justify-between gap-4 bg-gradient-to-r from-indigo-50 to-white rounded-t-3xl">
              <div>
                <p className="text-sm font-semibold text-indigo-600 mb-1">Nouvelle demande</p>
                <h3 className="text-2xl font-semibold text-slate-900">Informations client & brand kit</h3>
                <p className="text-sm text-slate-600 mt-1">Remplissez les informations ci-dessous pour créer une demande claire et exploitable par les agents IA.</p>
              </div>
              <button onClick={() => setShowModal(false)} className="w-10 h-10 rounded-full border border-slate-200 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-50 text-lg" aria-label="Fermer">✕</button>
            </div>

            <form onSubmit={onCreate} className="p-6 space-y-7">
              <section className="space-y-4">
                <div>
                  <h4 className="text-base font-semibold text-slate-900">1. Informations sur le client</h4>
                  <p className="text-sm text-slate-500">Ces informations aident à personnaliser la stratégie marketing.</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <Field label="Nom de la compagnie *" hint="Le nom officiel de la marque ou de l’entreprise.">
                    <input required className="input-modern" placeholder="Ex : Nova Santé" value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} />
                  </Field>
                  <Field label="Service / offre *" hint="Le service principal que vous souhaitez promouvoir.">
                    <input required className="input-modern" placeholder="Ex : Coaching nutritionnel, création de site web..." value={form.service} onChange={(e) => setForm({ ...form, service: e.target.value })} />
                  </Field>
                  <Field label="Région / ville ciblée *" hint="La zone géographique principale de vos clients.">
                    <input required className="input-modern" placeholder="Ex : Alger, Casablanca, Paris..." value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })} />
                  </Field>
                  <div className="hidden md:block" />
                </div>
                <Field label="Contexte supplémentaire" hint="Décrivez votre cible, vos objectifs, vos contraintes, vos concurrents ou toute information utile. Plus c’est clair, meilleur sera le résultat.">
                  <textarea
                    className="input-modern"
                    value={form.extraContext}
                    onChange={(e) => setForm({ ...form, extraContext: e.target.value })}
                    placeholder="Ex : Nous ciblons les PME à Alger. Objectif : générer des demandes de devis. Budget moyen. Concurrent principal : ... Délai : 2 semaines..."
                  />
                </Field>
              </section>

              <section className="space-y-4 border-t border-slate-200 pt-6">
                <div>
                  <h4 className="text-base font-semibold text-slate-900">2. Identité visuelle (brand kit)</h4>
                  <p className="text-sm text-slate-500">Ces éléments seront utilisés pour garder une communication cohérente, y compris dans les visuels générés.</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <Field label="Typographie principale" hint="Ex : Montserrat, Poppins, Playfair Display...">
                    <input className="input-modern" placeholder="Ex : Montserrat" value={form.mainTypography} onChange={(e) => setForm({ ...form, mainTypography: e.target.value })} />
                  </Field>
                  <Field label="Typographie secondaire" hint="Ex : Open Sans, Lato, Roboto...">
                    <input className="input-modern" placeholder="Ex : Open Sans" value={form.secondaryTypography} onChange={(e) => setForm({ ...form, secondaryTypography: e.target.value })} />
                  </Field>
                  <Field label="Couleur principale" hint="Choisissez une couleur ou saisissez un code hexadécimal.">
                    <div className="flex items-center gap-3">
                      <input type="color" className="h-12 w-14 rounded-lg border border-slate-300 bg-white p-1 cursor-pointer" value={form.primaryColor || '#4F46E5'} onChange={(e) => setForm({ ...form, primaryColor: e.target.value })} />
                      <input className="input-modern" placeholder="#4F46E5" value={form.primaryColor} onChange={(e) => setForm({ ...form, primaryColor: e.target.value })} />
                    </div>
                  </Field>
                  <Field label="Couleur secondaire" hint="Utilisée pour les accents, fonds ou textes.">
                    <div className="flex items-center gap-3">
                      <input type="color" className="h-12 w-14 rounded-lg border border-slate-300 bg-white p-1 cursor-pointer" value={form.secondaryColor || '#0F172A'} onChange={(e) => setForm({ ...form, secondaryColor: e.target.value })} />
                      <input className="input-modern" placeholder="#0F172A" value={form.secondaryColor} onChange={(e) => setForm({ ...form, secondaryColor: e.target.value })} />
                    </div>
                  </Field>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <Field label="Logo (téléversé)" hint="Formats conseillés : PNG, JPG, SVG. Le logo pourra être utilisé dans les visuels.">
                    <div className="upload-card">
                      <input
                        type="file"
                        accept="image/*"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          try {
                            setUploading('logo');
                            setLogoName(f.name);
                            const p = await uploadFile(f, 'logos');
                            setForm((v) => ({ ...v, logoPath: p }));
                          } catch (err: any) {
                            setError(err.message);
                          } finally {
                            setUploading(null);
                          }
                        }}
                      />
                      <div className="upload-card-inner">
                        <div className="upload-icon">⬆</div>
                        <div>
                          <div className="upload-title">{uploading === 'logo' ? 'Téléversement du logo...' : 'Cliquer pour choisir un logo'}</div>
                          <div className="upload-sub">ou glisser-déposer le fichier ici</div>
                        </div>
                      </div>
                    </div>
                    {logoName && <div className="upload-file-name">Fichier sélectionné : {logoName}{form.logoPath ? ' ✓' : ''}</div>}
                  </Field>

                  <Field label="Document d’informations (optionnel)" hint="PDF, Word, image... Ajoutez un brief, une offre, un catalogue ou tout document utile.">
                    <div className="upload-card">
                      <input
                        type="file"
                        accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,.txt"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          try {
                            setUploading('doc');
                            setDocName(f.name);
                            const p = await uploadFile(f, 'docs');
                            setForm((v) => ({ ...v, extraDocPath: p }));
                          } catch (err: any) {
                            setError(err.message);
                          } finally {
                            setUploading(null);
                          }
                        }}
                      />
                      <div className="upload-card-inner">
                        <div className="upload-icon">📄</div>
                        <div>
                          <div className="upload-title">{uploading === 'doc' ? 'Téléversement du document...' : 'Cliquer pour ajouter un document'}</div>
                          <div className="upload-sub">PDF, Word, image ou texte</div>
                        </div>
                      </div>
                    </div>
                    {docName && <div className="upload-file-name">Fichier sélectionné : {docName}{form.extraDocPath ? ' ✓' : ''}</div>}
                  </Field>
                </div>
              </section>

              {error && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>}

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-5">
                <button type="button" onClick={() => setShowModal(false)} className="btn-secondary">
                  Annuler
                </button>
                <button disabled={saving || uploading !== null} className="btn-primary min-w-[180px]">
                  {saving ? 'Enregistrement...' : uploading ? 'Téléversement en cours...' : 'Créer la demande'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {openRequest && (
        <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto border border-slate-200">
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
                <Info label="Service" value={openRequest.service} />
                <Info label="Téléphone" value={openRequest.contactPhone || '—'} />
                <Info label="Région" value={openRequest.region} />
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

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-slate-500 mb-1">{label}</div>
      <div className="text-slate-800 font-medium">{value}</div>
    </div>
  );
}
