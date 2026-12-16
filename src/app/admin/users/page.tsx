'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

type User = { id: string; name: string; email: string; role: 'SUPER_ADMIN' | 'CONSULTANT'; createdAt: string };

export default function AdminUsersPage() {
  const router = useRouter();
  const [me, setMe] = useState<any>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'CONSULTANT' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    const meRes = await fetch('/api/auth/me');
    const meData = await meRes.json();
    if (!meData.user || meData.user.role !== 'SUPER_ADMIN') { router.push('/dashboard'); return; }
    setMe(meData.user);
    const res = await fetch('/api/users');
    const data = await res.json();
    setUsers(data.users || []);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function createUser(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const res = await fetch('/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
    const data = await res.json();
    if (!res.ok) { setError(data.error || 'Erreur'); return; }
    setForm({ name: '', email: '', password: '', role: 'CONSULTANT' });
    await load();
  }

  return (
    <main className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-indigo-600">Marketing OS</p>
            <h1 className="text-xl font-semibold">Gestion des utilisateurs</h1>
          </div>
          <a href="/dashboard" className="px-3 py-2 text-sm rounded-lg border border-slate-300 hover:bg-slate-50">Retour dashboard</a>
        </div>
      </header>
      <div className="max-w-5xl mx-auto px-6 py-6 grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <h2 className="font-semibold mb-4">Créer un compte</h2>
          <form onSubmit={createUser} className="space-y-3">
            <input className="input" placeholder="Nom" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required />
            <input className="input" placeholder="Email" type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} required />
            <input className="input" placeholder="Mot de passe" type="password" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} required />
            <select className="input" value={form.role} onChange={e => setForm({ ...form, role: e.target.value })}>
              <option value="CONSULTANT">Consultant</option>
              <option value="SUPER_ADMIN">Super admin</option>
            </select>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button className="w-full rounded-lg bg-indigo-600 text-white py-2.5 font-medium hover:bg-indigo-700">Créer le compte</button>
          </form>
          <p className="text-xs text-slate-500 mt-3">Connecté en tant que {me?.email}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <h2 className="font-semibold mb-4">Comptes existants</h2>
          {loading ? <p className="text-sm text-slate-500">Chargement...</p> : (
            <div className="space-y-3">
              {users.map(u => (
                <div key={u.id} className="border border-slate-200 rounded-lg p-3">
                  <div className="font-medium">{u.name}</div>
                  <div className="text-sm text-slate-600">{u.email}</div>
                  <div className="text-xs text-slate-500 mt-1">{u.role === 'SUPER_ADMIN' ? 'Super admin' : 'Consultant'}</div>
                </div>
              ))}
              {users.length === 0 && <p className="text-sm text-slate-500">Aucun utilisateur.</p>}
            </div>
          )}
        </div>
      </div>
      <style jsx global>{`
        .input { width: 100%; border: 1px solid #cbd5e1; border-radius: 0.5rem; padding: 0.5rem 0.75rem; outline: none; background: white; }
        .input:focus { box-shadow: 0 0 0 2px rgba(99,102,241,0.35); border-color: #6366f1; }
      `}</style>
    </main>
  );
}
