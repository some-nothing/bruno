#!/usr/bin/env node
/**
 * Builds the vendored, patched copy of @faker-js/faker 9.9.0.
 *
 * GHSA-qxc2-j82w-r537 (@faker-js/faker <= 10.4.0): helpers.fake() resolves
 * "{{a.b.c(args)}}" by walking arbitrary properties, so "constructor.constructor(...)"
 * reaches Function and executes code. 10.x is ESM-only and cannot be loaded by Bruno's
 * CJS/Jest toolchain, so 9.9.0 is patched instead: the property walker refuses names
 * inherited from Object.prototype plus "prototype". Faker's own patterns only use
 * module/method names, so generated output is unchanged.
 *
 * The result is published under its own name and version (not as an official release).
 *
 * Usage: node scripts/build-patched-faker.js [--src <faker-9.9.0.tgz>] [--out <dir>]
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? fallback : path.resolve(process.argv[i + 1]);
};
const src = arg('--src', path.join(root, 'vendor/faker-patched/source/faker-js-faker-9.9.0.tgz'));
const outDir = arg('--out', path.join(root, 'vendor/faker-patched'));

const PATCHED_NAME = '@usebruno/faker-patched';
const PATCHED_VERSION = '9.9.0-bruno.1';
const guardFor = (prop) => `if(${prop} in Object.prototype||${prop}==="prototype")return;`;
const WALKER = /function (\w+)\((\w+),(\w+)\)\{switch\(typeof \2\)\{case"function":\{try\{\2=\2\(\)\}catch/;

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'faker-patch-'));
execFileSync('tar', ['-xzf', src, '-C', work]);
const pkgDir = path.join(work, 'package');

let patched = 0;
for (const file of fs.readdirSync(path.join(pkgDir, 'dist'))) {
  if (!/\.c?js$/.test(file)) continue;
  const full = path.join(pkgDir, 'dist', file);
  const code = fs.readFileSync(full, 'utf8');
  if (!code.includes('Invoking expressions which are not functions')) continue;
  const match = WALKER.exec(code);
  if (!match) throw new Error(`property walker not found in ${file}`);
  const [head, name, objArg, propArg] = match;
  const guard = guardFor(propArg);
  fs.writeFileSync(full, code.replace(head, `function ${name}(${objArg},${propArg}){${guard}switch(typeof ${objArg}){case"function":{try{${objArg}=${objArg}()}catch`));
  patched++;
}
if (patched !== 2) throw new Error(`expected to patch 2 bundles (cjs + esm), patched ${patched}`);

const manifestPath = path.join(pkgDir, 'package.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
if (manifest.name !== '@faker-js/faker' || manifest.version !== '9.9.0') {
  throw new Error(`unexpected source package ${manifest.name}@${manifest.version}`);
}
manifest.name = PATCHED_NAME;
manifest.version = PATCHED_VERSION;
manifest.description = `${manifest.description} (vendored copy of 9.9.0 with the GHSA-qxc2-j82w-r537 property-walk guard)`;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

fs.mkdirSync(outDir, { recursive: true });
const packed = execFileSync('npm', ['pack', '--pack-destination', outDir, '--silent', '--ignore-scripts', pkgDir], { encoding: 'utf8' }).trim();
console.log(`wrote ${path.join(outDir, packed)}`);
fs.rmSync(work, { recursive: true, force: true });
