import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import updaterMod from '../src/updater.js';

const { compareSemver, selectWindowsInstallerRelease } = updaterMod;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '..');

test('compareSemver orders desktop release versions accurately', () => {
  assert.equal(compareSemver('1.0.0', '1.2.0'), -1);
  assert.equal(compareSemver('1.1.0', '1.2.0'), -1);
  assert.equal(compareSemver('1.2.0', '1.2.0'), 0);
  assert.equal(compareSemver('v1.2.1', '1.2.0'), 1);
  assert.equal(compareSemver('1.10.0', '1.2.0'), 1);
});

test('selectWindowsInstallerRelease selects highest version x64 installer', () => {
  const manifest = {
    version: '1.2.0',
    releases: [
      {
        slug: 'ARCHI-DRAFT-Setup-1.1.0.exe',
        downloadName: 'ARCHI-DRAFT-Setup-1.1.0.exe',
        platform: 'windows',
        variant: 'installer-x64',
        version: '1.1.0',
        sizeBytes: 112781966,
        sha256: 'abc',
        url: 'https://archi-draft-worker.imserratex.workers.dev/api/public/downloads/ARCHI-DRAFT-Setup-1.1.0.exe',
      },
      {
        slug: 'ARCHI-DRAFT-Setup-1.2.0.exe',
        downloadName: 'ARCHI-DRAFT-Setup-1.2.0.exe',
        platform: 'windows',
        variant: 'installer-x64',
        version: '1.2.0',
        sizeBytes: 112900000,
        sha256: 'def123',
        url: 'https://archi-draft-worker.imserratex.workers.dev/api/public/downloads/ARCHI-DRAFT-Setup-1.2.0.exe',
      },
    ],
  };

  const selected = selectWindowsInstallerRelease(manifest);
  assert.ok(selected);
  assert.equal(selected.version, '1.2.0');
  assert.equal(selected.downloadName, 'ARCHI-DRAFT-Setup-1.2.0.exe');
  assert.equal(selected.sha256, 'DEF123');
});

test('Desktop package metadata sets publisher strictly to Draughtsman Studio with zero personal name references', () => {
  const pkg = JSON.parse(
    fs.readFileSync(path.join(desktopRoot, 'package.json'), 'utf8'),
  );
  const licenseTxt = fs.readFileSync(
    path.join(desktopRoot, 'assets', 'license.txt'),
    'utf8',
  );
  const mainJs = fs.readFileSync(
    path.join(desktopRoot, 'src', 'main.js'),
    'utf8',
  );

  assert.equal(pkg.version, '1.2.0');
  assert.equal(pkg.author.name, 'Draughtsman Studio');
  assert.ok(!JSON.stringify(pkg).toUpperCase().includes('MOSIN'));
  assert.ok(licenseTxt.includes('Publisher: Draughtsman Studio'));
  assert.ok(!licenseTxt.toUpperCase().includes('MOSIN'));
  assert.ok(mainJs.includes('Publisher: Draughtsman Studio'));
  assert.ok(!mainJs.toUpperCase().includes('MOSIN'));
});
