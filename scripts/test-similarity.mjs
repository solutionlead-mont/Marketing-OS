import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
const ID = process.argv[2] || 'cmy1tc59l0001w3um7nhyni88';
const r = await p.workflowElement.findMany({ where: { stepKey: 'profile', requestId: ID }, orderBy: { order: 'asc' } });
const avs = r.map((e) => ({ id: e.stableId, d: JSON.parse(e.data) }));
const GLOSSARY = {
  'air': 'climatisation', 'conditioning': 'climatisation', 'ac': 'climatisation', 'clim': 'climatisation',
  'system': 'systeme', 'existing': 'existant', 'unreliable': 'fragile', 'breakdowns': 'panne', 'breakdown': 'panne',
  'repeated': 'repetition', 'trips': 'declenchement', 'breaker': 'disjoncteur', 'repair': 'reparer',
  'replace': 'remplacer', 'whether': 'savoir', 'person': 'proprietaire', 'owner': 'proprietaire', "doesn't": 'ne',
  'know': 'savoir', 'worth': 'valeur', 'it': '', 'the': '', 'and': '', 'or': '', 'of': '', 'to': '', 'in': '', 'is': '',
  'thermostat': 'thermostat', 'wiring': 'cablage', 'modified': 'modifier', 'himself': 'lui', 'blocked': 'bloque',
  'limited': 'limite', 'compressor': 'compresseur', 'start': 'demarrer', 'safely': 'securite', 'restore': 'remettre',
  'appliance': 'appareil', 'fails': 'panne', 'fail': 'panne', 'reliable': 'fiable', 'home': 'logement',
};
const STOP = new Set(['le','la','les','de','des','du','un','une','et','ou','est','sont','dans','sur','pour','que','qui','ne','pas','se','sa','son','ses','il','elle','lui','au','aux','ce','cet','cette','plus','avec','par','sans','a','the','and','or','of','to','in','is','are','that','this','it','a','an','on','for','with','his','her','he','she','does','not','whether','doesnt','dont','know','person','someone','probleme','permanent','distinct','declencheur','source','hors','zone','citation','resume','hypothese']);
function toks(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9' ]/g, ' ').split(/\s+/)
    .map((t) => GLOSSARY[t] ?? t.replace(/^'|'$/g, ''))
    .filter((t) => t && !STOP.has(t))
    .map((t) => t.replace(/(ements|ement|ations|ation|s|es|ed|ing)$/, ''));
}
function jac(a, b) {
  const A = new Set(toks(a)), B = new Set(toks(b));
  const inter = [...A].filter((x) => B.has(x)).length;
  return { score: inter / new Set([...A, ...B]).size, inter: [...A].filter((x) => B.has(x)), A: [...A], B: [...B] };
}
for (let i = 0; i < avs.length; i++) for (let j = i + 1; j < avs.length; j++) {
  const res = jac(avs[i].d.probleme, avs[j].d.probleme);
  console.log(avs[i].id, avs[j].id, res.score.toFixed(3), 'shared:', res.inter.join(', '), '| onlyA:', res.A.filter(x=>!res.B.includes(x)).join(','), '| onlyB:', res.B.filter(x=>!res.A.includes(x)).join(','));
}
await p.$disconnect();
