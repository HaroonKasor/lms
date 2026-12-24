// QA round 8 / B3: does the per-account back-off reveal whether an account exists?
// Burn the free failures on NAME, then try a collation-equivalent spelling MySQL
// resolves to the same account (zero-width space, sharp s) that the unknown-name
// normaliser keeps distinct.
import { rec, saveResults, mkUser, login, RUN } from './lib.mjs';
const W = 'Wrong-pass-123';
async function probe(name, variant) {
  for (let i = 0; i < 5; i += 1) await login(name, W);
  const r = await login(variant, W);
  return r;
}
const code = (r) => r.data?.error?.code;
const u = await mkUser('enum');
const zw = (s) => `${s.slice(0, 5)}​${s.slice(5)}`;
const real = await probe(u.username, zw(u.username));
const ghostName = `qa-r8-${RUN}-ghostenum`;
const ghost = await probe(ghostName, zw(ghostName));
rec('B3-01', 'existing vs unknown name: answer after 5 failures + zero-width variant', `${real.status}/${ghost.status}`, real.status === ghost.status && code(real) === code(ghost), `existing -> ${real.status} ${code(real)}; unknown -> ${ghost.status} ${code(ghost)}`);
const u2 = await mkUser('enm2');
const realEmail = await probe(u2.username, u2.email);
const ghostEmail = await probe(`qa-r8-${RUN}-ghost2`, `qa-r8-${RUN}-ghost2@example.test`);
rec('B3-02', 'username->email linkage after 5 failures', `${realEmail.status}/${ghostEmail.status}`, realEmail.status === ghostEmail.status, `existing pair -> ${realEmail.status} ${code(realEmail)}; unknown pair -> ${ghostEmail.status} ${code(ghostEmail)}`);
saveResults('b3-enum');
