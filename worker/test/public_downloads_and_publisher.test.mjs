process.env.NODE_ENV = 'test';
import esbuild from 'esbuild';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workerRoot = path.resolve(__dirname, '..');

async function buildTestApp() {
  const bundlePath = path.join(
    workerRoot,
    'node_modules',
    '.test_app_bundle_downloads_pub.mjs',
  );
  esbuild.buildSync({
    entryPoints: [path.join(workerRoot, 'src', 'index.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: true,
    outfile: bundlePath,
  });

  const { default: app } = await import(`file://${bundlePath}`);
  return app;
}

test('Public Downloads Manifest & Publisher Attribution Suite', async (t) => {
  const app = await buildTestApp();

  await t.test('1. GET /api/public/downloads advertises v1.2.0 when R2 asset is uploaded', async () => {
    const envWithV120 = {
      STORAGE: {
        async head(key) {
          if (key === 'public-releases/v1.2.0/ARCHI-DRAFT-Setup-1.2.0.exe') {
            return { size: 112784425, httpEtag: '"etag-120"' };
          }
          return null;
        },
      },
    };

    const res = await app.fetch(
      new Request('https://archi-draft-worker.imserratex.workers.dev/api/public/downloads'),
      envWithV120,
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.version, '1.2.0');
    assert.equal(body.publisher, 'Draughtsman Studio');

    const latest = body.releases.find((r) => r.slug === 'ARCHI-DRAFT-Setup-1.2.0.exe');
    assert.ok(latest);
    assert.equal(latest.version, '1.2.0');
    assert.equal(latest.sizeBytes, 112784425);
    assert.equal(
      latest.sha256,
      '19A2B697769DD1A9B36AB23D74A13D245F9E6BA82ACB772A60469AC559157855',
    );
    assert.equal(latest.publisher, 'Draughtsman Studio');
  });

  await t.test('2. GET /api/public/downloads and alias route safely fall back to v1.1.0 before v1.2.0 R2 upload', async () => {
    const envWithoutV120 = {
      STORAGE: {
        async head(key) {
          if (key === 'public-releases/v1.1.0/ARCHI-DRAFT-Setup-1.1.0.exe') {
            return { size: 112781966, httpEtag: '"etag-110"' };
          }
          return null;
        },
        async get(key) {
          if (key === 'public-releases/v1.1.0/ARCHI-DRAFT-Setup-1.1.0.exe') {
            return {
              body: new ReadableStream({
                start(controller) {
                  controller.enqueue(new Uint8Array([77, 90]));
                  controller.close();
                },
              }),
              size: 112781966,
              httpEtag: '"etag-110"',
            };
          }
          return null;
        },
      },
    };

    const listRes = await app.fetch(
      new Request('https://archi-draft-worker.imserratex.workers.dev/api/public/downloads'),
      envWithoutV120,
    );
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.version, '1.1.0');
    assert.equal(
      listBody.releases.some((r) => r.slug === 'ARCHI-DRAFT-Setup-1.2.0.exe'),
      false,
    );

    const dlRes = await app.fetch(
      new Request(
        'https://archi-draft-worker.imserratex.workers.dev/api/public/downloads/windows-installer',
      ),
      envWithoutV120,
    );
    assert.equal(dlRes.status, 200);
    assert.match(
      dlRes.headers.get('content-disposition') || '',
      /ARCHI-DRAFT-Setup-1\.1\.0\.exe/,
    );
  });

  await t.test('3. Legal business profile fallback returns DRAUGHTSMAN STUDIO with zero Mosin references', async () => {
    const res = await app.fetch(
      new Request('https://archi-draft-worker.imserratex.workers.dev/api/legal/business-profile'),
      { DB: null },
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.businessProfile.legal_proprietor, 'DRAUGHTSMAN STUDIO');
    assert.equal(body.businessProfile.operating_brand, 'DRAUGHTSMAN STUDIO');
    assert.equal(body.businessProfile.grievance_officer_name, 'DRAUGHTSMAN STUDIO');
    assert.ok(!JSON.stringify(body).toUpperCase().includes('MOSIN'));
  });
});
