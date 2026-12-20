const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const manifest = JSON.parse(read('manifest.webmanifest'));
const desktop = read('electron/main.cjs');
const html = read('index.html');
const packageJson = JSON.parse(read('package.json'));
const worker = read('service-worker.js');
const entry = read('src/main.js');

assert.equal(manifest.display, 'fullscreen', 'PWA should request fullscreen display');
assert.equal(manifest.start_url, './', 'PWA start URL should be relative for project Pages');
assert.ok(html.includes('rel="manifest"'), 'HTML should link the PWA manifest');
assert.ok(html.includes('apple-mobile-web-app-capable'), 'HTML should include iOS home-screen metadata');
assert.ok(entry.includes("navigator.serviceWorker.register('./service-worker.js', {"), 'Game should register its service worker with explicit update behavior');
assert.ok(entry.includes("updateViaCache: 'none'"), 'Service worker script updates should bypass the HTTP cache');
assert.ok(entry.includes('await registration.update()'), 'Game should explicitly check for a new service worker version');
assert.ok(entry.includes('await navigator.serviceWorker.ready'), 'Game should wait for worker control before importing modules');
assert.ok(entry.includes("import('./renderer.js')"), 'Game modules should load after the service worker can cache them');
assert.ok(worker.includes("request.mode === 'navigate'"), 'Service worker should provide an offline navigation fallback');
assert.ok(worker.includes("neon-run-shell-v3"), 'A new cache version should invalidate stale cached app modules');
assert.ok(worker.includes("request.destination === 'script'"), 'JavaScript modules should use network-first caching');
assert.ok(desktop.includes('fullscreen: true'), 'Desktop window should launch fullscreen');
assert.ok(desktop.includes("mainWindow.loadFile"), 'Desktop app should load the packaged local game');
assert.equal(packageJson.main, 'electron/main.cjs', 'Electron entry point should be configured');
assert.ok(packageJson.build.files.includes('vendor/**/*'), 'Desktop package should include vendored Three.js');
assert.ok(packageJson.build.files.includes('manifest.webmanifest'), 'Desktop package should include the linked manifest');
assert.ok(packageJson.build.files.includes('icons/**/*'), 'Desktop package should include the linked app icon');
assert.ok(packageJson.build.mac.target.some(item => item.target === 'dmg'), 'macOS DMG target should be configured');
assert.ok(packageJson.build.win.target.some(item => item.target === 'nsis'), 'Windows installer target should be configured');

console.log('App shell checks passed: PWA manifest, offline shell, iOS metadata, fullscreen desktop and Windows/macOS packaging.');
