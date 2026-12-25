'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      setError(data.error || 'Connexion impossible');
      return;
    }
    router.push('/dashboard');
    router.refresh();
  }

  return (
    <main className='min-h-screen flex items-center justify-center p-6 bg-gradient-to-br from-slate-100 to-slate-200'>
      <div className='w-full max-w-md bg-white rounded-2xl shadow-sm border border-slate-200 p-8'>
        <div className='mb-6'>
          <p className='text-sm font-medium text-indigo-600'>Marketing OS</p>
          <h1 className='text-2xl font-semibold mt-1'>Connexion</h1>
          <p className='text-sm text-slate-500 mt-2'>Accédez au tableau de bord des demandes marketing.</p>
        </div>
        <form onSubmit={onSubmit} className='space-y-4'>
          <div>
            <label className='block text-sm font-medium mb-1'>Email</label>
            <input className='w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500' type='email' value={email} onChange={e => setEmail(e.target.value)} required />
          </div>
          <div>
            <label className='block text-sm font-medium mb-1'>Mot de passe</label>
            <input className='w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500' type='password' value={password} onChange={e => setPassword(e.target.value)} required />
          </div>
          {error && <p className='text-sm text-red-600'>{error}</p>}
          <button disabled={loading} className='w-full rounded-lg bg-indigo-600 text-white py-2.5 font-medium hover:bg-indigo-700 disabled:opacity-60'>
            {loading ? 'Connexion...' : 'Se connecter'}
          </button>
        </form>
      </div>
    </main>
  );
}