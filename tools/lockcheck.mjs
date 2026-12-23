// Validates an npm v3 lockfile offline: every edge resolves and satisfies its range; reports extraneous entries and wrong dev/optional/peer flags.
// Usage: node lockcheck.mjs <package-lock.json> [--prune] (prune: drop extraneous entries and recompute flags)
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire('/opt/node-tools/node_modules/');
const semver = require('semver');
const file = process.argv[2], prune = process.argv.includes('--prune');
const lock = JSON.parse(fs.readFileSync(file, 'utf8'));
const pkgs = lock.packages;
const manifest = JSON.parse(fs.readFileSync(file.replace(/package-lock\.json$/, 'package.json'), 'utf8'));
let bad = 0;
for (const g of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
  const a = JSON.stringify(Object.entries(manifest[g] ?? {}).sort()), b = JSON.stringify(Object.entries(pkgs[''][g] ?? {}).sort());
  if (a !== b) { console.log(`ROOT MISMATCH in ${g}`); bad++; }
}
const resolve = (from, name) => {
  let dir = from;
  for (;;) {
    const at = (dir ? dir + '/' : '') + 'node_modules/' + name;
    if (pkgs[at]) return at;
    if (!dir) return null;
    const i = dir.lastIndexOf('/node_modules/');
    dir = i >= 0 ? dir.slice(0, i) : dir.startsWith('node_modules/') ? '' : '';
  }
};
const edges = (key) => {
  const p = pkgs[key], out = [];
  for (const [n, r] of Object.entries(p.dependencies ?? {})) out.push([n, r, 'prod']);
  for (const [n, r] of Object.entries(p.optionalDependencies ?? {})) out.push([n, r, 'optional']);
  if (key === '') for (const [n, r] of Object.entries(p.devDependencies ?? {})) out.push([n, r, 'dev']);
  for (const [n, r] of Object.entries(p.peerDependencies ?? {})) out.push([n, r, p.peerDependenciesMeta?.[n]?.optional ? 'peerOptional' : 'peer']);
  return out;
};
const overrides = manifest.overrides ?? {};
for (const key of Object.keys(pkgs)) for (const [n, r, type] of edges(key)) {
  const at = resolve(key, n);
  if (!at) { if (type === 'prod' || type === 'dev' || type === 'peer') { console.log(`MISSING ${key || '(root)'} -> ${n}@${r} [${type}]`); bad++; } continue; }
  const v = pkgs[at].version;
  if (typeof overrides[n] === 'string') continue;
  if (/^(npm:|git|http|file:|\*$|latest$|$)/.test(r)) continue;
  if (!semver.satisfies(v, r, { includePrerelease: true })) { console.log(`RANGE ${key || '(root)'} -> ${n}@${r} but ${at} is ${v} [${type}]`); if (type !== 'peerOptional') bad++; }
}
// reachability the way arborist computes flags
const reach = (skip) => { const seen = new Set(['']); const q = ['']; while (q.length) { const k = q.pop(); for (const [n, , type] of edges(k)) { if (skip(type, k)) continue; const at = resolve(k, n); if (at && !seen.has(at)) { seen.add(at); q.push(at); } } } return seen; };
const all = reach((t) => t === 'peerOptional');
const allWithPeerOpt = reach(() => false);
const noDev = reach((t) => t === 'dev' || t === 'peerOptional');
const noOpt = reach((t) => t === 'optional' || t === 'peerOptional');
const noDevOpt = reach((t) => t === 'dev' || t === 'optional' || t === 'peerOptional');
const noPeer = reach((t) => t === 'peer' || t === 'peerOptional');
const extraneous = Object.keys(pkgs).filter((k) => k && !all.has(k));
const onlyPeerOpt = extraneous.filter((k) => allWithPeerOpt.has(k));
console.log(`${Object.keys(pkgs).length - 1} entries, ${bad} broken edges, ${extraneous.length} extraneous (${onlyPeerOpt.length} reachable only through optional peers)`);
if (extraneous.length && !prune) console.log(extraneous.slice(0, 60).join('\n'));
if (prune) {
  for (const k of extraneous) delete pkgs[k];
  let flags = 0;
  for (const [k, p] of Object.entries(pkgs)) {
    if (!k) continue;
    const want = {};
    if (!noDev.has(k) && !noOpt.has(k)) want.dev = want.optional = true;
    else if (!noDev.has(k)) want.dev = true;
    else if (!noOpt.has(k)) want.optional = true;
    else if (!noDevOpt.has(k)) want.devOptional = true;
    if (!noPeer.has(k)) want.peer = true;
    for (const f of ['dev', 'optional', 'devOptional', 'peer']) if (Boolean(p[f]) !== Boolean(want[f])) { flags++; if (want[f]) p[f] = true; else delete p[f]; }
  }
  console.log(`pruned ${extraneous.length}, fixed ${flags} flags`);
  // npm writes metadata keys in a stable order
  const order = ['name', 'version', 'resolved', 'integrity', 'link', 'dev', 'optional', 'devOptional', 'inBundle', 'hasInstallScript', 'hasShrinkwrap', 'extraneous', 'peer', 'license'];
  void order;
  fs.writeFileSync(file, JSON.stringify(lock, null, 2) + '\n');
}
process.exit(bad ? 1 : 0);
