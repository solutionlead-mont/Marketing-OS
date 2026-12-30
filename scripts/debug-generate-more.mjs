import http from 'node:http';
const BASE = 'http://localhost:3000';
const ID = process.argv[2] || 'cmy1tc59l0001w3um7nhyni88';
const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'admin@local.test', password: 'Admin123!' }),
});
const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
const pairKey = process.argv[3] || 'AV-01|O-01|CAP-01';
const res = await new Promise((resolve, reject) => {
  const body = JSON.stringify({ action: 'generate-more', pairKey });
  const req = http.request(`${BASE}/api/requests/${ID}/redactions-study`, {
    method: 'POST', timeout: 1800000,
    headers: { 'content-type': 'application/json', cookie, 'content-length': Buffer.byteLength(body) },
  }, (r) => {
    let raw = '';
    r.setEncoding('utf8');
    r.on('data', (c) => { raw += c; });
    r.on('end', () => resolve({ status: r.statusCode, data: JSON.parse(raw || '{}') }));
  });
  req.on('timeout', () => req.destroy(new Error('Timeout')));
  req.on('error', reject);
  req.write(body);
  req.end();
});
console.log('status=', res.status, 'keys=', Object.keys(res.data));
console.log(JSON.stringify({ ...res.data, state: undefined }, null, 2).slice(0, 2000));
