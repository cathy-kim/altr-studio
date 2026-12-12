#!/usr/bin/env node
// Checks the npm packages before a release: packs each one with pnpm (prepack builds dist),
// lists what the tarball holds, installs the tarballs into an empty project with npm
// and imports them from Node ESM and from TypeScript (moduleResolution bundler and node16).
//
//   pnpm packages:check          # run every step, then delete the temporary folder
//   pnpm packages:check --keep   # keep the temporary folder and print its path
//
// It does not publish. Run it from the repository root after `pnpm install`.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

const ROOT = process.cwd();
/** Named exports each entry point must have (Node ESM smoke test). */
const SMOKE = {
  '@brnd-corp/altr-pack': ['readOcpack', 'parsePackJson', 'verifyManifestSignature', 'LOCALES'],
  '@brnd-corp/altr-pack/languages': ['LOCALES', 'MARKETS'],
  '@brnd-corp/altr-pack/messages': ['setPackMessages'],
  '@brnd-corp/altr-plugin-api': ['parseManifest', 'computeTrust', 'PAGE_TOKENS'],
  '@brnd-corp/altr-world-format': ['validateWorld', 'storyPackToWorld', 'worldHash', 'WORLD_LIMITS'],
};
/**
 * TypeScript lines per package. Each block has a wrong call under @ts-expect-error:
 * it only compiles when the declarations are real types and not any.
 */
const TYPES = {
  '@brnd-corp/altr-pack': [
    "import { readOcpack, type PackManifest } from '@brnd-corp/altr-pack';",
    "import { LOCALES } from '@brnd-corp/altr-pack/languages';",
    "import { setPackMessages } from '@brnd-corp/altr-pack/messages';",
    'export const locales: readonly string[] = LOCALES;',
    'export type PackUses = [PackManifest, typeof readOcpack, typeof setPackMessages];',
    '// @ts-expect-error setPackMessages takes one argument',
    'setPackMessages({ message: () => \'\', issue: () => \'\' }, 1);',
  ],
  '@brnd-corp/altr-plugin-api': [
    "import { parseManifest, type PluginManifest } from '@brnd-corp/altr-plugin-api';",
    'export type PluginUses = [PluginManifest, typeof parseManifest];',
    '// @ts-expect-error parseManifest needs the raw value and a context',
    'parseManifest();',
  ],
  '@brnd-corp/altr-world-format': [
    "import { validateWorld, type World } from '@brnd-corp/altr-world-format';",
    'export type WorldUses = [World];',
    'export const checked = validateWorld({});',
    '// @ts-expect-error validateWorld takes an input and options, not three arguments',
    'validateWorld({}, {}, 1);',
  ],
};
/** The only files a tarball may hold (paths inside the package folder). */
const ALLOWED = [/^package\.json$/, /^LICENSE$/, /^NOTICE$/, /^README\.md$/, /^dist\/.+\.(?:js|d\.ts|js\.map|d\.ts\.map)$/];
/** Files that must never ship even under dist/. */
const FORBIDDEN = [/\.test\./, /(?:^|\/)fixtures\//, /\.tsbuildinfo$/];

const keep = process.argv.includes('--keep');
const win = process.platform === 'win32';

/** The packages to publish (publishConfig.access public), dependencies first: plugin-api builds against pack's dist. */
function publishablePackages() {
  const found = readdirSync(join(ROOT, 'packages'), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => ({ dir: join(ROOT, 'packages', d.name), manifest: readManifest(join(ROOT, 'packages', d.name)) }))
    .filter((p) => p.manifest?.publishConfig?.access === 'public');
  const names = new Set(found.map((p) => p.manifest.name));
  const ordered = [];
  const visit = (p) => {
    if (ordered.includes(p)) return;
    for (const dep of Object.keys(p.manifest.dependencies ?? {})) {
      const inner = found.find((q) => q.manifest.name === dep);
      if (names.has(dep) && inner !== undefined) visit(inner);
    }
    ordered.push(p);
  };
  for (const p of found) visit(p);
  return ordered;
}

function readManifest(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  } catch {
    return undefined;
  }
}

function run(cmd, args, cwd) {
  // pnpm and npm are .cmd shims on Windows: they need a shell there.
  return execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], shell: win });
}

/** Entry names in a .tgz (ustar, with the pax and GNU long-name headers npm and pnpm write). */
function tarEntries(file) {
  const tar = gunzipSync(readFileSync(file));
  const names = [];
  let longName = null;
  for (let off = 0; off + 512 <= tar.length;) {
    const header = tar.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break;
    const field = (start, len) => header.subarray(start, start + len).toString('utf8').replace(/\0.*$/s, '');
    const size = Number.parseInt(field(124, 12).trim() || '0', 8);
    const type = field(156, 1);
    const body = tar.subarray(off + 512, off + 512 + size);
    if (type === 'L') longName = body.toString('utf8').replace(/\0.*$/s, '');
    else if (type === 'x') longName = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(body.toString('utf8'))?.[1] ?? longName;
    else if (type === '0' || type === '') {
      const prefix = field(345, 155);
      names.push(longName ?? (prefix === '' ? field(0, 100) : `${prefix}/${field(0, 100)}`));
      longName = null;
    }
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return names;
}

function fail(message) {
  console.error(`FAIL ${message}`);
  process.exitCode = 1;
}

const work = mkdtempSync(join(tmpdir(), 'altr-npm-check-'));
try {
  const tarballs = {};
  const packages = publishablePackages();
  if (packages.length === 0) throw new Error('no package under packages/ has publishConfig.access public');
  for (const { dir, manifest } of packages) {
    const before = new Set(readdirSync(work));
    run('pnpm', ['pack', '--pack-destination', work], dir);
    const made = readdirSync(work).filter((f) => f.endsWith('.tgz') && !before.has(f));
    if (made.length !== 1) throw new Error(`${manifest.name}: expected one tarball, found ${made.join(', ') || 'none'}`);
    const tgz = join(work, made[0]);
    tarballs[manifest.name] = tgz;

    const files = tarEntries(tgz).map((n) => n.replace(/^package\//, '')).sort();
    console.log(`\n${manifest.name}@${manifest.version} (${made[0]}): ${files.length} files`);
    for (const f of files) console.log(`  ${f}`);
    for (const f of files) {
      if (!ALLOWED.some((re) => re.test(f)) || FORBIDDEN.some((re) => re.test(f))) fail(`${manifest.name}: unexpected file in the tarball: ${f}`);
    }
    for (const need of ['package.json', 'LICENSE', 'README.md', 'dist/index.js', 'dist/index.d.ts']) {
      if (!files.includes(need)) fail(`${manifest.name}: the tarball has no ${need}`);
    }

    // The packed manifest is what npm users get: no private flag, dist exports, real versions.
    const packed = JSON.parse(gunzipToFile(tgz, 'package/package.json'));
    if (packed.private !== undefined) fail(`${manifest.name}: the packed package.json still has "private" (publish from the public repository export)`);
    if (JSON.stringify(packed.exports ?? {}).includes('/src/')) fail(`${manifest.name}: the packed exports still point at src`);
    for (const [name, spec] of Object.entries(packed.dependencies ?? {})) {
      if (String(spec).startsWith('workspace:')) fail(`${manifest.name}: dependency ${name} is still ${spec}`);
      // A sibling package pinned to one exact version would install twice after a patch release of it
      // (two module states, instanceof across copies fails). Sibling ranges must be caret ranges.
      if (tarballs[name] !== undefined && !String(spec).startsWith('^')) fail(`${manifest.name}: dependency ${name} is ${spec}, expected a caret range`);
    }
    for (const [key, target] of Object.entries(packed.exports ?? {})) {
      if (typeof target === 'object' && target !== null && target.default === undefined) fail(`${manifest.name}: exports ${key} has no default condition (require(esm) needs it)`);
    }
    // Declarations must point at the .js/.d.ts files that ship, not at the .ts sources that do not.
    for (const f of files.filter((n) => n.endsWith('.d.ts'))) {
      if (/(?:from |import\()'\.\.?\/[^']+\.ts'/.test(gunzipToFile(tgz, `package/${f}`))) fail(`${manifest.name}: ${f} imports a relative .ts path`);
    }
    if (packed.license !== 'Apache-2.0') fail(`${manifest.name}: license is ${packed.license}`);
  }

  // Install the tarballs into an empty project. overrides make plugin-api's @brnd-corp/altr-pack come from the local tarball too.
  const consumer = join(work, 'consumer');
  mkdirSync(consumer);
  const local = Object.fromEntries(Object.entries(tarballs).map(([name, file]) => [name, `file:${file.replace(/\\/g, '/')}`]));
  writeFileSync(join(consumer, 'package.json'), `${JSON.stringify({ name: 'altr-npm-check', private: true, type: 'module', dependencies: local, overrides: local }, null, 2)}\n`);
  run('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', '--loglevel=error'], consumer);

  // Node ESM: every entry point loads and has the named exports.
  const smoke = Object.entries(SMOKE).filter(([spec]) => Object.keys(tarballs).some((name) => spec === name || spec.startsWith(`${name}/`)));
  writeFileSync(join(consumer, 'smoke.mjs'), [
    ...smoke.map(([spec], i) => `import * as m${i} from '${spec}';`),
    'const missing = [];',
    ...smoke.map(([spec, names], i) => `for (const n of ${JSON.stringify(names)}) if (m${i}[n] === undefined) missing.push('${spec} ' + n);`),
    "if (missing.length > 0) { console.error('missing exports: ' + missing.join(', ')); process.exit(1); }",
    `console.log('node esm: ${smoke.length} entry points load');`,
    '',
  ].join('\n'));
  process.stdout.write(run(process.execPath, ['smoke.mjs'], consumer));
  // CommonJS callers load the ESM build through require(esm) (Node 22.12 and later) and the default condition.
  if (process.features?.require_module === true) {
    writeFileSync(join(consumer, 'smoke.cjs'), [
      ...smoke.map(([spec, names]) => `if (require('${spec}').${names[0]} === undefined) throw new Error('require ${spec}');`),
      `console.log('node require: ${smoke.length} entry points load');`,
      '',
    ].join('\n'));
    process.stdout.write(run(process.execPath, ['smoke.cjs'], consumer));
  } else console.log('node require: skipped (this Node has no require(esm))');

  // TypeScript: the declarations resolve under both resolutions, with library checks on.
  const typeLines = Object.entries(TYPES).filter(([name]) => tarballs[name] !== undefined).flatMap(([, lines]) => lines);
  writeFileSync(join(consumer, 'types.ts'), [...typeLines, 'export {};', ''].join('\n'));
  const tsc = createRequire(join(ROOT, 'package.json')).resolve('typescript/bin/tsc');
  for (const [moduleResolution, module] of [['bundler', 'esnext'], ['node16', 'node16']]) {
    const config = `tsconfig.${moduleResolution}.json`;
    writeFileSync(join(consumer, config), `${JSON.stringify({ compilerOptions: { target: 'ES2022', module, moduleResolution, strict: true, noEmit: true, skipLibCheck: false, types: [], lib: ['ES2023', 'DOM'] }, files: ['types.ts'] }, null, 2)}\n`);
    try {
      run(process.execPath, [tsc, '-p', config], consumer);
      console.log(`typescript ${moduleResolution}: ok`);
    } catch (err) {
      fail(`typescript ${moduleResolution}:\n${err.stdout ?? err}`);
    }
  }
} finally {
  if (keep) console.log(`\nkept ${work}`);
  else rmSync(work, { recursive: true, force: true });
}
if (process.exitCode === 1) console.error('\nnpm package check failed');
else console.log('\nnpm package check passed');

/** One file's text from a .tgz. */
function gunzipToFile(tgz, path) {
  const tar = gunzipSync(readFileSync(tgz));
  for (let off = 0; off + 512 <= tar.length;) {
    const header = tar.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break;
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '');
    const size = Number.parseInt(header.subarray(124, 136).toString('utf8').replace(/\0.*$/s, '').trim() || '0', 8);
    if (name === path) return tar.subarray(off + 512, off + 512 + size).toString('utf8');
    off += 512 + Math.ceil(size / 512) * 512;
  }
  throw new Error(`${tgz}: no ${path}`);
}
