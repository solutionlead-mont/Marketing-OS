'use client';

import DemandeForm from '@/components/DemandeForm';

export default function DemandeClientPage() {
  return (
    <main className="min-h-screen px-4 py-8 md:py-12">
      <div className="max-w-5xl mx-auto">
        <div className="mb-6 text-center">
          <p className="text-sm font-semibold text-indigo-600 tracking-wide">MARKETING OS</p>
          <h1 className="text-3xl md:text-4xl font-semibold text-slate-900 mt-2">Formulaire de demande marketing</h1>
          <p className="text-slate-600 mt-3 max-w-2xl mx-auto">
            Remplissez ce formulaire pour nous transmettre votre besoin. Notre équipe pourra ensuite traiter votre demande.
          </p>
        </div>

        <div className="bg-white rounded-3xl shadow-xl border border-slate-200 overflow-hidden">
          <div className="p-6 md:p-8 border-b border-slate-200 bg-gradient-to-r from-indigo-50 to-white">
            <h2 className="text-2xl font-semibold text-slate-900">Informations client & brand kit</h2>
            <p className="text-sm text-slate-600 mt-1">
              Plus les informations sont claires, plus le résultat sera précis.
            </p>
          </div>

          <div className="p-6 md:p-8">
            <DemandeForm />
          </div>
        </div>

        <p className="text-center text-xs text-slate-500 mt-4">
          Les informations envoyées seront utilisées uniquement pour traiter votre demande marketing.
        </p>
      </div>
    </main>
  );
}
