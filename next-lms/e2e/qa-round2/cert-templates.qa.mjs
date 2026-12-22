/*
 * QA round 2: certificate template CRUD + upload validation (fake magic bytes, SVG, oversize, path tricks).
 * Run from next-lms/:  node e2e/qa-round2/cert-templates.qa.mjs
 * Creates templates named "QA-R2 …" (non-default) and deletes them at the end; never touches template 1.
 */
import { BASE, check, note, summary, req, session, errCode } from './lib.mjs';
import { makeLearner } from './fixtures.mjs';

const admin = await session('demo-admin');
const instr = await session('demo-instructor');
const L = await makeLearner('tpl');
const base = (await req('/api/admin/certificate-templates/1', { cookie: admin })).data?.template;
const fields = base?.fields;
check('admin reads default template', !!fields, `${base ? 'ok' : 'missing'}`);
for (const [who, c] of [['anonymous', undefined], ['learner', L.cookie], ['instructor', instr]]) {
    const r = await req('/api/admin/certificate-templates', { cookie: c });
    const p = await req('/api/admin/certificate-templates', { method: 'POST', cookie: c, body: { name: 'x', fields } });
    check(`${who} list/create templates refused`, [401, 403].includes(r.status) && [401, 403].includes(p.status), `${r.status}/${p.status}`);
}
async function multipart(json, files) {
    const fd = new FormData();
    fd.append('template', typeof json === 'string' ? json : JSON.stringify(json));
    for (const [name, bytes, type, filename] of files) fd.append(name, new Blob([bytes], { type }), filename);
    const r = await fetch(`${BASE}/api/admin/certificate-templates`, { method: 'POST', headers: { cookie: admin }, body: fd });
    const text = await r.text(); let data = null; try { data = JSON.parse(text); } catch { /* */ }
    return { status: r.status, data, text };
}
const png = (w, h, tail = Buffer.alloc(0)) => { const b = Buffer.alloc(24); Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(b); b.writeUInt32BE(13, 8); b.write('IHDR', 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return Buffer.concat([b, tail]); };
const made = [];
const tpl = { name: 'QA-R2 template', fields, signerName: '<script>alert(1)</script>', signerTitle: '"><img src=x onerror=alert(1)>' };
const cases = [
    ['SVG as image/svg+xml', [['background', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', 'image/svg+xml', 'x.svg']], 400],
    ['SVG claimed image/png', [['background', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', 'image/png', 'x.png']], 400],
    ['HTML with PNG magic + sane IHDR (polyglot)', [['background', png(100, 100, Buffer.from('<html><script>alert(1)</script></html>')), 'image/png', 'x.png']], 'info'],
    ['PNG magic with 9000px', [['background', png(9000, 10), 'image/png', 'x.png']], 400],
    ['JPEG magic only', [['background', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]), 'image/jpeg', 'x.jpg']], 400],
    ['GIF', [['background', Buffer.from('GIF89a'), 'image/gif', 'x.gif']], 400],
    ['6 MB PNG', [['background', png(100, 100, Buffer.alloc(6 * 1024 * 1024)), 'image/png', 'x.png']], 413],
];
for (const [label, files, expect] of cases) {
    const r = await multipart(tpl, files);
    if (r.status === 201) made.push(r.data?.template?.id);
    if (expect === 'info') note(`template upload ${label}`, `${r.status} ${errCode(r) || ''} url=${r.data?.template?.backgroundUrl}`);
    else check(`template upload ${label} -> ${expect}`, r.status === expect, `${r.status} ${errCode(r)} ${r.data?.error?.field || ''}`);
}
for (const [label, extra] of [['backgroundUrl traversal', { backgroundUrl: 'private:certificate-templates/../../.env.local' }], ['backgroundUrl external', { backgroundUrl: 'https://evil.example/x.png' }],
    ['backgroundUrl file://', { backgroundUrl: 'file:///etc/passwd' }], ['unknown key', { owner: 1 }], ['isDefault string', { isDefault: 'true' }], ['fields x 2', { fields: { ...fields, recipient: { x: 2, y: 0.5 } } }]]) {
    const r = await req('/api/admin/certificate-templates', { method: 'POST', cookie: admin, body: { ...tpl, ...extra } });
    if (r.status === 201) made.push(r.data?.template?.id);
    note(`template JSON ${label}`, `${r.status} ${errCode(r) || ''} ${r.data?.error?.field || ''}`);
    if (/unknown|isDefault|fields/.test(label)) check(`template JSON ${label} -> 400`, r.status === 400, `${r.status}`);
}
const okT = await req('/api/admin/certificate-templates', { method: 'POST', cookie: admin, body: tpl });
const id = okT.data?.template?.id; if (id) made.push(id);
check('create template JSON 201', okT.status === 201, `${okT.status} ${errCode(okT)}`);
const prev = await req(`/api/admin/certificate-templates/${id}/preview`, { method: 'POST', cookie: admin, json: false });
note('preview PDF', `${prev.status} ${prev.headers.get('content-type')} ${prev.buf.length} bytes`);
const trav = made.find(Boolean);
for (const bad of ['abc', '0', '99999999']) {
    const r = await req(`/api/admin/certificate-templates/${bad}`, { cookie: admin });
    check(`template GET bad id ${bad} -> 400/404`, r.status === 400 || r.status === 404, `${r.status} ${errCode(r)}`);
}
const bindL = await req('/api/admin/courses/46/certificate-template', { method: 'PUT', cookie: L.cookie, body: { templateId: id } });
check('learner cannot bind template', [401, 403].includes(bindL.status), `${bindL.status}`);
const bindBad = await req('/api/admin/courses/46/certificate-template', { method: 'PUT', cookie: admin, body: { templateId: '1' } });
check('bind templateId string -> 400', bindBad.status === 400, `${bindBad.status} ${errCode(bindBad)}`);
for (const t of made.filter(Boolean)) {
    const d = await req(`/api/admin/certificate-templates/${t}`, { method: 'DELETE', cookie: admin });
    note(`delete template ${t}`, `${d.status}`);
}
console.log('trav sample', trav);
process.exit(summary() ? 1 : 0);
