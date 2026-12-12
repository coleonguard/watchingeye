// After a sweep: every planted bug must be found (kind + scenario + a selector/message fragment), and nothing
// unplanned may be reported above low. Expected misses are reported, never fail the script.
import { readdirSync, readFileSync } from 'node:fs';
import { benchRecord } from '../bench-record.mjs';

// One problem can show in several scenarios: check each scenario it showed in, against all its messages.
const perScenario = (fs) => fs.flatMap((f) => (f.scenarios ?? [f.scenario]).map((s) => ({ ...f, scenario: s, message: (f.messages ?? [f.message]).join(' | ') })));
const found = perScenario(JSON.parse(readFileSync(new URL('./.watchingeye/run/findings.json', import.meta.url), 'utf8')));

const planted = [
  { id: 'P1 pass kept after the API stops', kind: 'pass-not-backed', scenario: 'gone', frag: 'badge.pass' },
  { id: 'P1b header kept green after the API stops', kind: 'pass-not-backed', scenario: 'gone', frag: 'span#summary' },
  { id: 'P2 billing badge pass while API says fail', kind: 'pass-not-backed', scenario: 'failing', frag: 'billing' },
  { id: 'P3 header green on stale data', kind: 'pass-not-backed', scenario: 'stale', frag: 'span#summary' },
  { id: 'P4 empty fleet: "0 of 0 healthy" in green', kind: 'pass-not-backed', scenario: 'empty', frag: 'span#summary' },
  { id: 'P5 drawer covers Pause polling', kind: 'covered', frag: 'button#pause' },
  { id: 'P5b drawer covers Refresh', kind: 'covered', frag: 'button#refresh' },
  { id: 'P6 page error on an empty fleet', kind: 'page-error', scenario: 'empty', frag: "reading 'name'" },
  { id: 'P7 icon button with no name', kind: 'axe:button-name', frag: '#refresh' },
  // Found by the claim rules (0.2), not planted on purpose: the same poll() bug, in words.
  { id: 'P8 "All systems operational" kept after the API stops', kind: 'pass-not-backed', scenario: 'gone', frag: 'banner' },
  { id: 'P9 "N s ago" kept after the API stops', kind: 'stale-claim', scenario: 'gone', frag: 'ago' },
  // Integrations (verdict colours): amber where the API says fail.
  { id: 'P10 queue drawn amber while the API says fail', kind: 'verdict-mismatch', scenario: 'failing', frag: 'queue' },
];
// What a finding would look like if watchingeye caught them. They are expected NOT to show up.
const misses = [
  { id: 'M1 header "7 of 8 healthy" while the list shows 6 pass', kind: /./, scenario: 'failing', frag: 'summary' },
  { id: 'M2 "All systems operational" in plain text on stale data', kind: /./, scenario: 'stale', frag: 'banner' },
];

const hit = (p, f) => (p.kind instanceof RegExp ? p.kind.test(f.kind) : f.kind === p.kind)
  && (!p.scenario || f.scenario === p.scenario)
  && `${f.selector ?? ''} ${f.message}`.includes(p.frag);
const above = (f) => f.severity === 'high' || f.severity === 'medium';
const line = (f) => `${f.severity} ${f.kind} [${f.scenario}] ${f.selector ?? ''} :: ${f.message}`;

let bad = 0;
for (const p of planted) {
  const n = found.filter((f) => hit(p, f)).length;
  console.log(`${n ? 'found ' : 'MISSED'} ${p.id}${n ? ` (${n} finding${n > 1 ? 's' : ''})` : ''}`);
  if (!n) bad++;
}
for (const m of misses) {
  const n = found.filter((f) => hit(m, f)).length;
  console.log(`${n ? 'caught (unexpected, good)' : 'missed as expected'}: ${m.id}`);
}
// Start-up noise: the 401 before the first status is info, never a finding.
const early = found.filter((f) => `${f.message}`.includes('/api/me'));
const earlyOk = early.length > 0 && early.every((f) => f.severity === 'info' && f.message.includes('before the page was ready'));
console.log(`${earlyOk ? 'ok    ' : 'WRONG '} I1 the 401 before the page is ready is info only (${early.map((f) => f.severity).join(', ') || 'not seen'})`);
if (!earlyOk) bad++;
// Replays on tape: every replay the monkey wrote reproduces, and its spec still compiles.
const reproDir = new URL('./.watchingeye/run/repro/', import.meta.url);
const repros = (() => { try { return readdirSync(reproDir).filter((f) => /^[0-9a-f]+\.json$/.test(f)).map((f) => JSON.parse(readFileSync(new URL(f, reproDir), 'utf8'))); } catch { return []; } })();
for (const r of repros) console.log(`${r.reproduced && !r.broken ? 'ok    ' : 'WRONG '} I2 replay ${r.id} (${r.kind}) ${r.reproduced ? `reproduced ${r.mode === 'tape' ? 'from its tape' : 'live'}` : 'did not reproduce'}${r.broken ? ', spec broken' : ''}`);
bad += repros.filter((r) => r.broken).length;
const unplanned = found.filter((f) => above(f) && !planted.some((p) => hit(p, f)) && !misses.some((m) => hit(m, f)));
for (const f of unplanned) console.log(`UNEXPECTED ${line(f)}`);
const lows = found.filter((f) => !above(f) && !planted.some((p) => hit(p, f)));
if (lows.length) console.log(`(${lows.length} unplanned low/info findings, allowed)`);
bad += unplanned.length;
benchRecord(import.meta.url, {
  planted: planted.map((p) => ({ id: p.id.split(' ')[0], rule: p.kind, found: found.some((f) => hit(p, f)) })),
  misses: misses.map((m) => ({ id: m.id.split(' ')[0], found: found.some((f) => hit(m, f)) })),
  findings: found.filter(above).map((f) => ({ ...f, known: planted.some((p) => hit(p, f)) || misses.some((m) => hit(m, f)) })),
});
console.log(bad ? `ops-dashboard: FAIL (${bad} problem${bad > 1 ? 's' : ''})` : `ops-dashboard: PASS — ${planted.length} planted found, ${found.length} findings, nothing unexpected above low`);
process.exit(bad ? 1 : 0);
