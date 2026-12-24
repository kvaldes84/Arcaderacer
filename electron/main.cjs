const { app, BrowserWindow, Menu, globalShortcut, protocol } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

const APP_ROOT = path.resolve(__dirname, '..');
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ogg': 'audio/ogg',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

protocol.registerSchemesAsPrivileged([{
  scheme: 'arcaderacer',
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    corsEnabled: true,
    stream: true
  }
}]);

let mainWindow;

function registerAppProtocol() {
  protocol.handle('arcaderacer', async request => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405 });
    }
    const url = new URL(request.url);
    if (url.hostname !== 'app') return new Response('Not found', { status: 404 });

    let relativePath;
    try {
      relativePath = decodeURIComponent(url.pathname).replace(/^\\/+/, '');
    } catch {
      return new Response('Bad request', { status: 400 });
    }
    if (!relativePath || relativePath.endsWith('/')) relativePath += 'index.html';
    const filePath = path.resolve(APP_ROOT, relativePath);
    if (filePath !== APP_ROOT && !filePath.startsWith(APP_ROOT + path.sep)) {
      return new Response('Not found', { status: 404 });
    }

    try {
      const data = await fs.readFile(filePath);
      const headers = new Headers({
        'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Accept-Ranges': 'bytes'
      });
      const range = request.headers.get('range');
      if (range) {
        const match = /^bytes=(\\d*)-(\\d*)$/.exec(range);
        if (!match) return new Response(null, { status: 416 });
        const start = match[1] ? Number(match[1]) : 0;
        const end = match[2] ? Math.min(Number(match[2]), data.length - 1) : data.length - 1;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= data.length) {
          return new Response(null, { status: 416 });
        }
        const chunk = data.subarray(start, end + 1);
        headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + data.length);
        headers.set('Content-Length', String(chunk.length));
        return new Response(request.method === 'HEAD' ? null : chunk, { status: 206, headers });
      }
      headers.set('Content-Length', String(data.length));
      return new Response(request.method === 'HEAD' ? null : data, { headers });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    show: false,
    fullscreen: true,
    autoHideMenuBar: true,
    backgroundColor: '#17203a',
    title: 'Neon Run',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true
    }
  });

  Menu.setApplicationMenu(null);
  mainWindow.on('closed', () => { mainWindow = null; });

  // Migrate existing file:// localStorage once, without changing any game save keys.
  const migrationMarker = path.join(app.getPath('userData'), 'arcaderacer-origin-migration-v1.json');
  let migrationComplete = false;
  try { await fs.access(migrationMarker); migrationComplete = true; } catch {}

  let migrationQuery = '';
  let migrationReady = false;
  if (!migrationComplete) {
    try {
      await mainWindow.loadFile(path.join(APP_ROOT, 'index.html'));
      const snapshot = await mainWindow.webContents.executeJavaScript(
        'JSON.stringify(Object.entries(localStorage))'
      );
      const encoded = Buffer.from(snapshot || '[]', 'utf8').toString('base64url');
      if (encoded.length <= 48000) {
        migrationQuery = '?legacyStorage=' + encodeURIComponent(encoded);
        migrationReady = true;
      }
    } catch {
      // If the legacy origin cannot be read, continue with a clean secure origin.
    }
  }

  try {
    await mainWindow.loadURL('arcaderacer://app/index.html' + migrationQuery);
    if (!migrationComplete && migrationReady) {
      try {
        await fs.mkdir(app.getPath('userData'), { recursive: true });
        await fs.writeFile(migrationMarker, JSON.stringify({
          completedAt: new Date().toISOString()
        }), 'utf8');
      } catch (error) {
        console.warn('Could not save the local-storage migration marker:', error);
      }
    }
    mainWindow.show();
  } catch (error) {
    console.error('Unable to load the secure application origin:', error);
    await mainWindow.loadFile(path.join(APP_ROOT, 'index.html'));
    mainWindow.show();
  }
}

app.whenReady().then(async () => {
  registerAppProtocol();
  await createWindow();
  globalShortcut.register('F11', () => {
    if (mainWindow) mainWindow.setFullScreen(!mainWindow.isFullScreen());
  });
  globalShortcut.register('Escape', () => {
    if (mainWindow && mainWindow.isFullScreen()) mainWindow.setFullScreen(false);
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
