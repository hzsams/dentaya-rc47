// Isolated form comparison. Uses the same mesh builder and optical surface
// as the workbench. No project, scan, account or remote service is required.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRestorationGeometry } from '../src/lib/cad-restoration-shape.ts';
import { cadRestorationSurface } from '../src/lib/cad-restoration-surface.ts';

const { chromium } = await import(process.env.DENTAYA_PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.DENTAYA_PLAYWRIGHT_MODULE).href : 'playwright');
const dir = process.env.DENTAYA_SCREENSHOT_DIR;
const codes = ['11', '13', '14', '16', '44', '45', '46', '47'];
const teeth = codes.map(code => {
  const g = createRestorationGeometry(12, code, 'anatomic_crown', 'natural', 'balanced');
  const result = { code, position: Array.from(g.getAttribute('position').array), indices: Array.from(g.index.array) };
  g.dispose();
  return result;
});
const browser = await chromium.launch({
  executablePath: process.env.DENTAYA_CHROMIUM_PATH || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.route('**/*', route => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (['three.module.js', 'three.core.js'].includes(name)) {
      return route.fulfill({ path: path.resolve('node_modules/three/build', name), contentType: 'text/javascript' });
    }
    if (name) return route.abort();
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#1b2938;display:grid;grid-template-columns:repeat(4,1fr);font:600 22px sans-serif;color:#dce6f2}div{height:540px;position:relative;box-shadow:inset 0 0 0 1px #35485d}b{position:absolute;left:20px;top:14px}canvas{display:block}</style>' });
  });
  await page.goto('http://127.0.0.1/');
  const counts = await page.evaluate(async ({ teeth, finish }) => {
    const T = await import('/three.module.js');
    const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(480, 248);
    renderer.setClearColor(0x1b2938);
    const scene = new T.Scene();
    const camera = new T.OrthographicCamera(-10, 10, 248/48, -248/48, .1, 100);
    const key = new T.DirectionalLight(0xfff7ec, 2.35);
    key.position.set(-5, -3, 4);
    const rim = new T.DirectionalLight(0xd1edff, 1.3);
    rim.position.set(3, 4, 2);
    scene.add(key, rim, new T.HemisphereLight(0xe6f3ff, 0x736358, 1.2));
    const material = new T.MeshPhysicalMaterial({ color: 0xeee4ce, ...finish });
    const result = [];
    for (const {code, position, indices} of teeth) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
      g.setIndex(indices);
      g.computeVertexNormals();
      g.center();
      const mesh = new T.Mesh(g, material);
      scene.add(mesh);
      const cell = document.createElement('div');
      const tag = document.createElement('b');
      tag.textContent = 'FDI ' + code;
      cell.append(tag);
      document.body.append(cell);
      for (const direction of [[0, 0, 1], [.33, -.92, .4]]) {
        camera.position.set(...direction).multiplyScalar(20);
        camera.lookAt(0, 0, 0);
        renderer.render(scene, camera);
        result.push(renderer.info.render.triangles);
        const canvas = document.createElement('canvas');
        canvas.width = 480;
        canvas.height = 248;
        canvas.style.marginTop = '19px';
        canvas.getContext('2d').drawImage(renderer.domElement, 0, 0);
        cell.append(canvas);
      }
      scene.remove(mesh);
      g.dispose();
    }
    material.dispose();
    renderer.dispose();
    return result;
  }, { teeth, finish: cadRestorationSurface(true, true) });
  assert.deepEqual(counts, teeth.flatMap(t => [t.indices.length / 3, t.indices.length / 3]));
  if (dir) {
    await mkdir(dir, { recursive: true });
    await page.screenshot({ path: path.join(dir, 'cad-anatomy-1920.png') });
  }
  console.log(JSON.stringify({ codes, views: counts.length, triangles: counts, pass: true }));
} finally {
  await browser.close();
}
