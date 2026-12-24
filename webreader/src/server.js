const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { URL } = require('node:url');
const crypto = require('node:crypto');
const JSZip = require('jszip');
const { cleanTitle, cleanTitles } = require('./titles');

const PORT = Number.parseInt(process.env.WEBREADER_PORT || '3000', 10);
const YACR_SERVER_URL = process.env.YACR_SERVER_URL || 'http://localhost:60000';
const DEBUG = process.env.WEBREADER_DEBUG === '1';
const BASIC_AUTH_USERNAME = process.env.WEBREADER_BASIC_AUTH_USERNAME || '';
const BASIC_AUTH_PASSWORD = process.env.WEBREADER_BASIC_AUTH_PASSWORD || '';
const BASIC_AUTH_ENABLED = BASIC_AUTH_USERNAME !== '' && BASIC_AUTH_PASSWORD !== '';
const AUTH_COOKIE_NAME = 'webreader_auth';
const ROOT_FOLDER_ID = '1';
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const INLINE_ICON_DATA_URI = 'data:image/svg+xml,' + encodeURIComponent(String.raw`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#08110b"/><path d="M126 170c7-53 45-87 94-87 27 0 54 10 77 29-41 3-73 31-84 75" fill="none" stroke="#635d58" stroke-width="26" stroke-linecap="round"/><path d="M386 170c-7-53-45-87-94-87-27 0-54 10-77 29 41 3 73 31 84 75" fill="none" stroke="#635d58" stroke-width="26" stroke-linecap="round"/><path d="M173 197 119 263 204 249Z" fill="#d9cfbd"/><path d="M339 197 393 263 308 249Z" fill="#d9cfbd"/><ellipse cx="256" cy="286" rx="120" ry="132" fill="#f2ebdc"/><ellipse cx="256" cy="231" rx="92" ry="72" fill="#f2ebdc"/><ellipse cx="205" cy="225" rx="40" ry="56" fill="#d9cfbd"/><ellipse cx="307" cy="225" rx="40" ry="56" fill="#d9cfbd"/><ellipse cx="256" cy="256" rx="100" ry="78" fill="#f2ebdc"/><ellipse cx="256" cy="326" rx="72" ry="57" fill="#e8d9cf"/><ellipse cx="216" cy="271" rx="9" ry="12" fill="#1a1210"/><ellipse cx="296" cy="271" rx="9" ry="12" fill="#1a1210"/><ellipse cx="233" cy="338" rx="11" ry="8" fill="#b8a19d"/><ellipse cx="279" cy="338" rx="11" ry="8" fill="#b8a19d"/><ellipse cx="256" cy="403" rx="98" ry="48" fill="#f2ebdc"/><ellipse cx="201" cy="417" rx="28" ry="40" fill="#d9cfbd"/><ellipse cx="311" cy="417" rx="28" ry="40" fill="#d9cfbd"/></svg>`);

function debugLog(...args) {
  if (DEBUG) console.log(...args);
}

function timingSafeEqualString(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function createAuthCookieValue() {
  return crypto.createHash('sha256').update(`${BASIC_AUTH_USERNAME}:${BASIC_AUTH_PASSWORD}`).digest('hex');
}

function parseCookies(req) {
  const cookieHeader = req.headers.cookie || '';
  return Object.fromEntries(cookieHeader.split(';').map((part) => part.trim()).filter(Boolean).map((part) => {
    const separatorIndex = part.indexOf('=');
    if (separatorIndex === -1) return [part, ''];
    return [part.slice(0, separatorIndex), decodeURIComponent(part.slice(separatorIndex + 1))];
  }));
}

function isAuthorized(req) {
  if (!BASIC_AUTH_ENABLED) return true;
  const cookies = parseCookies(req);
  const authCookie = cookies[AUTH_COOKIE_NAME] || '';
  const expected = createAuthCookieValue();
  return timingSafeEqualString(authCookie, expected);
}

function setAuthCookie(res) {
  res.setHeader('Set-Cookie', `${AUTH_COOKIE_NAME}=${encodeURIComponent(createAuthCookieValue())}; Path=/; HttpOnly; SameSite=Lax`);
}

function clearAuthCookie(res) {
  res.setHeader('Set-Cookie', `${AUTH_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function renderLoginPage({ username = '', error = '', next = '/' }) {
  const activeTheme = 'matrix';
  const errorHtml = error ? `<div class="login-error">${escapeHtml(error)}</div>` : '';
  return `<!doctype html>
<html lang="en">
  <head>
    ${pageHead('Login - YACReaderWeb', WEB_THEMES[activeTheme].themeColor)}
    <style>
      :root { font-family: Inter, system-ui, sans-serif; color-scheme: dark; }
      ${renderThemeCss()}
      * { box-sizing: border-box; }
      body { margin: 0; min-height: 100vh; background: var(--bg); color: var(--text); overflow: hidden; }
      .login-shell {
        min-height: 100vh;
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: max(24px, calc(24px + var(--safe-area-top))) 24px max(24px, calc(24px + var(--safe-area-bottom)));
        background:
          radial-gradient(circle at 12% 18%, rgba(50,255,112,0.24), transparent 26%),
          radial-gradient(circle at 82% 24%, rgba(255,138,61,0.28), transparent 22%),
          radial-gradient(circle at 74% 72%, rgba(184,92,255,0.24), transparent 24%),
          radial-gradient(circle at 28% 78%, rgba(84,172,255,0.22), transparent 26%),
          linear-gradient(180deg, #040704 0%, #08110b 45%, #050805 100%);
      }
      .login-art {
        position: absolute;
        inset: -12%;
        filter: blur(34px) saturate(1.25);
        opacity: 0.95;
        pointer-events: none;
      }
      .login-art::before,
      .login-art::after {
        content: '';
        position: absolute;
        inset: 0;
      }
      .login-art::before {
        background:
          radial-gradient(circle at 14% 22%, rgba(50,255,112,0.42), transparent 18%),
          radial-gradient(circle at 78% 16%, rgba(255,191,64,0.38), transparent 16%),
          radial-gradient(circle at 82% 74%, rgba(184,92,255,0.36), transparent 19%),
          radial-gradient(circle at 22% 78%, rgba(84,172,255,0.34), transparent 18%),
          linear-gradient(120deg, transparent 0%, rgba(255,255,255,0.08) 18%, transparent 27%, rgba(255,255,255,0.06) 36%, transparent 48%, rgba(255,255,255,0.08) 60%, transparent 72%);
      }
      .login-art::after {
        background:
          linear-gradient(100deg, transparent 0 8%, rgba(255,110,64,0.24) 8% 11%, transparent 11% 23%, rgba(74,222,128,0.22) 23% 27%, transparent 27% 44%, rgba(96,165,250,0.22) 44% 48%, transparent 48% 63%, rgba(216,180,254,0.22) 63% 67%, transparent 67% 100%),
          linear-gradient(180deg, rgba(0,0,0,0.2), rgba(0,0,0,0.55));
        mix-blend-mode: screen;
      }
      .login-panel {
        position: relative;
        width: min(100%, 460px);
        padding: 28px;
        border-radius: 28px;
        border: 1px solid var(--border);
        background: color-mix(in srgb, var(--bg-panel) 78%, rgba(0,0,0,0.34));
        box-shadow: 0 28px 80px rgba(0,0,0,0.45);
        backdrop-filter: blur(20px);
      }
      .login-brand { display:flex; align-items:center; gap:14px; }
      .login-brand-icon {
        width: 64px;
        height: 64px;
        flex: 0 0 auto;
        border-radius: 18px;
        padding: 10px;
        background: color-mix(in srgb, var(--bg-card) 72%, rgba(50,255,112,0.18));
        border: 1px solid var(--border);
        box-shadow: 0 12px 28px rgba(0,0,0,0.28);
      }
      .login-brand-copy { min-width: 0; }
      .login-title { margin: 0; font-size: clamp(22px, 3.4vw, 30px); line-height: 1.1; }
      .login-copy { margin: 8px 0 0; color: var(--text-dim); font-size: 13px; line-height: 1.4; }
      .login-form { display: grid; gap: 14px; margin-top: 24px; }
      .login-label { display: grid; gap: 8px; font-size: 13px; color: var(--text-dim); }
      .login-input {
        width: 100%;
        border: 1px solid var(--border);
        border-radius: 16px;
        background: color-mix(in srgb, var(--bg-card) 78%, rgba(0,0,0,0.18));
        color: var(--text);
        padding: 14px 16px;
        font: inherit;
      }
      .login-input:focus { outline: 2px solid color-mix(in srgb, var(--accent) 68%, transparent); outline-offset: 1px; }
      .login-button {
        border: none;
        border-radius: 16px;
        padding: 14px 18px;
        font: inherit;
        font-weight: 800;
        letter-spacing: 0.04em;
        color: #041108;
        background: linear-gradient(135deg, #32ff70, #8bffb2 55%, #54acff 120%);
        box-shadow: 0 12px 28px rgba(50,255,112,0.24);
        cursor: pointer;
      }
      .login-error {
        margin-top: 18px;
        padding: 12px 14px;
        border-radius: 16px;
        border: 1px solid rgba(255,110,110,0.28);
        background: rgba(110,18,18,0.34);
        color: #ffd7d7;
      }
      .login-note { margin-top: 16px; color: var(--text-dim); font-size: 12px; }
      @media (max-width: 640px) {
        .login-panel { padding: 24px 20px; border-radius: 24px; }
        .login-brand { align-items:flex-start; }
        .login-brand-icon { width: 56px; height: 56px; border-radius: 16px; }
      }
    </style>
  </head>
  <body class="theme-${activeTheme}">
    <main class="login-shell">
      <div class="login-art" aria-hidden="true"></div>
      <section class="login-panel">
        <div class="login-brand">
          <img class="login-brand-icon" src="${INLINE_ICON_DATA_URI}" alt="YACReaderWeb icon">
          <div class="login-brand-copy">
            <h1 class="login-title">YACReaderWeb</h1>
            <p class="login-copy">Credentials defined in your compose file</p>
          </div>
        </div>
        ${errorHtml}
        <form class="login-form" method="post" action="/login">
          <input type="hidden" name="next" value="${escapeHtml(next)}">
          <label class="login-label">Username
            <input class="login-input" type="text" name="username" value="${escapeHtml(username)}" autocomplete="username" required>
          </label>
          <label class="login-label">Password
            <input class="login-input" type="password" name="password" autocomplete="current-password" required>
          </label>
          <button class="login-button" type="submit">Enter Library</button>
        </form>
      </section>
    </main>
  </body>
</html>`;
}

function sendLoginRedirect(req, res) {
  const target = req.url || '/';
  const location = `/login?next=${encodeURIComponent(target)}`;
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store, max-age=0' });
  res.end();
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => {
      chunks.push(chunk);
      if (Buffer.concat(chunks).length > 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// Only allow redirects that stay on this site.
function safeNextPath(candidate) {
  try {
    const base = 'http://local.invalid';
    const url = new URL(candidate || '/', base);
    const target = url.pathname + url.search;
    if (url.origin === base && !target.startsWith('//')) return target;
  } catch {}
  return '/';
}

async function handleLogin(req, res, url) {
  if (!BASIC_AUTH_ENABLED) {
    sendRedirect(res, '/');
    return true;
  }

  const next = safeNextPath(url.searchParams.get('next'));

  if (req.method === 'GET') {
    sendHtml(res, 200, renderLoginPage({ next }));
    return true;
  }

  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return true;
  }

  let body = '';
  try {
    body = await readRequestBody(req);
  } catch (error) {
    res.writeHead(413, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(error.message);
    return true;
  }

  const form = new URLSearchParams(body);
  const username = form.get('username') || '';
  const password = form.get('password') || '';
  const postNext = safeNextPath(form.get('next'));

  if (timingSafeEqualString(username, BASIC_AUTH_USERNAME) && timingSafeEqualString(password, BASIC_AUTH_PASSWORD)) {
    setAuthCookie(res);
    res.writeHead(302, { Location: postNext, 'Cache-Control': 'no-store, max-age=0' });
    res.end();
    return true;
  }

  sendHtml(res, 401, renderLoginPage({ username, error: 'Wrong username or password.', next: postNext }));
  return true;
}

function handleLogout(res) {
  clearAuthCookie(res);
  res.writeHead(302, { Location: '/login', 'Cache-Control': 'no-store, max-age=0' });
  res.end();
  return true;
}

const APPLE_SPLASH_LINKS = [
  ['1320x2868.png', 'screen and (device-width: 440px) and (device-height: 956px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)'],
  ['2868x1320.png', 'screen and (device-width: 440px) and (device-height: 956px) and (-webkit-device-pixel-ratio: 3) and (orientation: landscape)'],
  ['1290x2796.png', 'screen and (device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)'],
  ['2796x1290.png', 'screen and (device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3) and (orientation: landscape)'],
  ['1179x2556.png', 'screen and (device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)'],
  ['2556x1179.png', 'screen and (device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3) and (orientation: landscape)'],
  ['1170x2532.png', 'screen and (device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)'],
  ['2532x1170.png', 'screen and (device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and (orientation: landscape)'],
  ['1125x2436.png', 'screen and (device-width: 375px) and (device-height: 812px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)'],
  ['2436x1125.png', 'screen and (device-width: 375px) and (device-height: 812px) and (-webkit-device-pixel-ratio: 3) and (orientation: landscape)'],
  ['1242x2688.png', 'screen and (device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)'],
  ['2688x1242.png', 'screen and (device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 3) and (orientation: landscape)'],
  ['828x1792.png', 'screen and (device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)'],
  ['1792x828.png', 'screen and (device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 2) and (orientation: landscape)'],
  ['1536x2048.png', 'screen and (device-width: 768px) and (device-height: 1024px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)'],
  ['2048x1536.png', 'screen and (device-width: 768px) and (device-height: 1024px) and (-webkit-device-pixel-ratio: 2) and (orientation: landscape)'],
  ['1668x2388.png', 'screen and (device-width: 834px) and (device-height: 1194px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)'],
  ['2388x1668.png', 'screen and (device-width: 834px) and (device-height: 1194px) and (-webkit-device-pixel-ratio: 2) and (orientation: landscape)'],
  ['1640x2360.png', 'screen and (device-width: 820px) and (device-height: 1180px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)'],
  ['2360x1640.png', 'screen and (device-width: 820px) and (device-height: 1180px) and (-webkit-device-pixel-ratio: 2) and (orientation: landscape)'],
  ['2048x2732.png', 'screen and (device-width: 1024px) and (device-height: 1366px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)'],
  ['2732x2048.png', 'screen and (device-width: 1024px) and (device-height: 1366px) and (-webkit-device-pixel-ratio: 2) and (orientation: landscape)'],
].map(([fileName, media]) => `<link rel="apple-touch-startup-image" href="/apple-splash/${fileName}" media="${media}" />`).join('\n  ');

const STATIC_CONTENT_TYPES = {
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function pageHead(title, themeColor = '#08110b') {
  return `<meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
  <meta name="theme-color" content="${themeColor}">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black">
  <meta name="apple-mobile-web-app-title" content="YACReaderWeb">
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="icon" href="${INLINE_ICON_DATA_URI}" type="image/svg+xml">
  <link rel="shortcut icon" href="${INLINE_ICON_DATA_URI}" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  ${APPLE_SPLASH_LINKS}
  <style>
    :root {
      --safe-area-top: env(safe-area-inset-top, 0px);
      --safe-area-bottom: env(safe-area-inset-bottom, 0px);
      --mobile-pwa-top-offset: 0px;
    }

    @media (max-width: 900px) and (display-mode: standalone) {
      :root {
        --mobile-pwa-top-offset: 44px;
      }
    }
  </style>
  <title>${title}</title>`;
}

function renderComicReaderShell({ title, backUrl, pageLabel, toolbarShown, toolbarPinned, zoom, spread, totalDisplayPages = 1, page = 0 }) {
  const overlayFontSize = Math.max(128, Math.min(360, 240));
  const safeAreaTop = 'var(--safe-area-top, env(safe-area-inset-top, 0px))';
  const safeAreaBottom = 'var(--safe-area-bottom, env(safe-area-inset-bottom, 0px))';
  const mobilePwaTopOffset = 'var(--mobile-pwa-top-offset, 0px)';
  const readerChromeHeight = toolbarShown ? 'var(--reader-toolbar-h)' : '32px';
  const viewerTopInset = `calc(${safeAreaTop} + ${mobilePwaTopOffset} + ${readerChromeHeight})`;
  const viewerBottomInset = `calc(16px + ${safeAreaBottom})`;
  return `
      <div style="display:flex;flex-direction:column;height:100vh;background:#000;overflow:hidden">
        <div id="toolbar" style="position:fixed;top:calc(${safeAreaTop});left:0;right:0;height:${toolbarShown ? 'var(--reader-toolbar-h)' : '0'};opacity:${toolbarShown ? '1' : '0'};overflow:hidden;z-index:19;transition:height 160ms ease, opacity 200ms ease;background:var(--reader-toolbar-bg);border-bottom:${toolbarShown ? '1px solid var(--reader-toolbar-border)' : 'none'};display:flex;align-items:center;padding:${toolbarShown ? '0 8px' : '0'};gap:8px;font-size:12px;pointer-events:${toolbarShown ? 'auto' : 'none'};backdrop-filter:blur(12px);">
          ${toolbarShown ? `<a href="${backUrl}" class="rb rb-secondary toolbar-back" aria-label="Back to library"><svg class="ic" aria-hidden="true"><use href="#i-back"></use></svg><span>Back</span></a>` : ''}
          ${toolbarShown ? `<div class="toolbar-title" style="flex:1;min-width:40px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${title}</div>` : ''}
          ${toolbarShown ? `<input id="page-range" type="range" min="0" max="${Math.max(0, totalDisplayPages - 1)}" step="1" value="${page}" aria-label="Page progress">` : ''}
          ${toolbarShown ? `<button type="button" data-action="prev" class="rb rb-secondary"><svg class="ic" aria-hidden="true"><use href="#i-prev"></use></svg></button>` : ''}
          ${toolbarShown ? `<label class="page-label"><input id="page-input" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" aria-label="Current page" value="${page === 0 ? 'Cover' : page}"><span id="page-total"> / ${totalDisplayPages}</span></label>` : ''}
          ${toolbarShown ? `<button type="button" data-action="next" class="rb rb-secondary"><svg class="ic" aria-hidden="true"><use href="#i-next"></use></svg></button>` : ''}
          ${toolbarShown ? `<button type="button" data-action="spread" class="rb rb-primary">${spread ? 'Spread' : 'Single'}</button>` : ''}
          ${toolbarShown ? `<button type="button" data-action="fit" class="rb rb-primary">${zoom > 100 ? 'Fit Width' : 'Fit Screen'}</button>` : ''}
          ${toolbarShown ? `<button type="button" data-action="menu" class="rb rb-secondary"><svg class="ic" aria-hidden="true"><use href="#i-more"></use></svg></button>` : ''}
          ${toolbarShown ? `<button type="button" data-action="pin" class="rb rb-${toolbarPinned ? 'active' : 'secondary'}"><svg class="ic" aria-hidden="true"><use href="#i-pin"></use></svg></button>` : ''}
        </div>

        <div id="viewer" style="position:relative;flex:1;overflow:${zoom > 100 ? 'auto' : 'hidden'};background:#000;display:flex;align-items:${zoom > 100 ? 'flex-start' : 'center'};justify-content:center;cursor:pointer;min-height:0;padding:${viewerTopInset} 0 ${viewerBottomInset};">
          <div id="side-arrow-left" style="position:absolute;left:16px;top:50%;transform:translateY(-50%);pointer-events:none;z-index:8;color:rgba(255,255,255,0.42);opacity:0.42;transition:opacity 200ms ease;text-shadow:0 10px 30px rgba(0,0,0,0.72);font-size:min(14vw,88px);font-weight:800;line-height:1;">&lt;</div>
          <div id="side-arrow-right" style="position:absolute;right:16px;top:50%;transform:translateY(-50%);pointer-events:none;z-index:8;color:rgba(255,255,255,0.42);opacity:0.42;transition:opacity 200ms ease;text-shadow:0 10px 30px rgba(0,0,0,0.72);font-size:min(14vw,88px);font-weight:800;line-height:1;">&gt;</div>
          <div style="display:flex;align-items:center;justify-content:center;min-width:${zoom > 100 ? 'max-content' : '100%'};min-height:${zoom > 100 ? 'max-content' : '100%'};padding:0 16px;"></div>
        </div>

        <div id="page-overlay" style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:9;opacity:0;transition:opacity 500ms ease, background 200ms ease;background:transparent;color:rgba(255,255,255,0.68);text-shadow:0 10px 30px rgba(0,0,0,0.7);font-size:${overlayFontSize}px;font-weight:800;letter-spacing:-0.05em;"></div>

        <div id="zoom-controls" style="position:fixed;right:12px;top:calc(50% + (${safeAreaTop} - ${safeAreaBottom}) / 2);transform:translateY(-50%);z-index:10;display:flex;flex-direction:column;align-items:center;gap:8px;padding:10px 8px;border-radius:999px;background:var(--reader-chrome-bg);border:1px solid var(--reader-toolbar-border);box-shadow:0 12px 30px rgba(0,0,0,0.35);opacity:0.8;transition:opacity 200ms ease;backdrop-filter:blur(12px);">
          <button id="zoom-in" style="width:30px;height:30px;padding:0;border-radius:999px;background:var(--reader-button-secondary-bg);color:var(--reader-button-text);border:none;cursor:pointer;font-size:16px;line-height:1;">+</button>
          <input id="zoom-range" type="range" min="100" max="300" step="10" value="${zoom}" style="writing-mode:vertical-lr;direction:rtl;width:28px;height:180px;accent-color:var(--reader-range-accent);">
          <div style="min-width:42px;text-align:center;color:var(--reader-text-dim);font-size:11px;">${zoom}%</div>
          <button id="zoom-out" style="width:30px;height:30px;padding:0;border-radius:999px;background:var(--reader-button-secondary-bg);color:var(--reader-button-text);border:none;cursor:pointer;font-size:16px;line-height:1;">−</button>
        </div>

        ${!toolbarShown ? `<div id="page-range-wrap"><input id="page-range" type="range" min="0" max="${Math.max(0, totalDisplayPages - 1)}" step="1" value="${page}" aria-label="Page progress"></div>` : ''}

        ${!toolbarShown ? `<button id="toolbar-toggle" style="position:fixed;top:calc(${safeAreaTop} + ${mobilePwaTopOffset});left:50%;transform:translateX(-50%);min-width:112px;height:32px;padding:0 18px 8px;border:none;border-radius:0 0 14px 14px;border-bottom:1px solid var(--reader-toolbar-border);border-left:1px solid var(--reader-toolbar-border);border-right:1px solid var(--reader-toolbar-border);background:var(--reader-chrome-bg-soft);color:var(--reader-text-dim);z-index:20;font-size:11px;font-weight:500;letter-spacing:0.04em;line-height:1;opacity:0.8;backdrop-filter:blur(12px);">▼ menu</button>` : ''}
      </div>`;
}

async function serveStaticAsset(res, assetPath) {
  const normalized = path.normalize(assetPath).replace(/^\.+[\/\\]/, '');
  const fullPath = path.join(PUBLIC_DIR, normalized);
  const shouldBypassCache = normalized === 'comic-reader.js' || normalized === 'service-worker.js' || normalized === 'manifest.webmanifest';

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return true;
  }

  try {
    const body = await fs.readFile(fullPath);
    const ext = path.extname(fullPath);
    res.writeHead(200, {
      'Content-Type': STATIC_CONTENT_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': shouldBypassCache ? 'no-store, max-age=0' : 'public, max-age=3600'
    });
    res.end(body);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') {
      return false;
    }
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Failed to load asset: ${error.message}`);
    return true;
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getRequestId(req, res) {
  const cookie = req.headers.cookie || '';
  const match = cookie.match(/(?:^|;\s*)webreader_request_id=([^;]+)/);

  if (match) {
    return decodeURIComponent(match[1]);
  }

  const requestId = crypto.randomUUID();
  res.setHeader('Set-Cookie', `webreader_request_id=${encodeURIComponent(requestId)}; Path=/; HttpOnly; SameSite=Lax`);
  return requestId;
}

async function fetchJson(pathname, requestId, options = {}) {
  const url = new URL(pathname, YACR_SERVER_URL);
  const headers = {
    'x-request-id': requestId,
    accept: 'application/json',
    ...(options.headers || {})
  };
  let response;

  try {
    response = await fetch(url, {
      method: options.method || 'GET',
      headers,
      body: options.body
    });
  } catch (error) {
    throw new Error(`Could not reach upstream ${url.origin}: ${error.message}`);
  }

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Upstream request failed: ${response.status} ${response.statusText}${body ? ` - ${body.slice(0, 200)}` : ''}`);
  }

  return response.json();
}

function getCoverFileName(item) {
  if (!item || !item.library_id) {
    return null;
  }

  if (item.type === 'comic' && item.hash) {
    return `${item.hash}.jpg`;
  }

  if (item.type === 'folder') {
    if (item.custom_image) {
      return item.custom_image;
    }

    if (item.first_comic_hash) {
      return `${item.first_comic_hash}.jpg`;
    }
  }

  return null;
}

function getCoverUrl(item) {
  const fileName = getCoverFileName(item);
  if (!fileName) {
    return null;
  }

  return `/covers/${encodeURIComponent(item.library_id)}/${fileName.split('/').map(encodeURIComponent).join('/')}`;
}

function getComicDownloadUrl(item) {
  if (!item || !item.library_id || !item.id) {
    return null;
  }

  return `/libraries/${encodeURIComponent(item.library_id)}/comics/${encodeURIComponent(item.id)}/download`;
}

const WEB_THEMES = {
  matrix: {
    themeColor: '#08110b', bg: '#080c08', panel: '#0d140d', card: '#101811', cardHover: '#152119', text: '#e8fbe8', textDim: '#6a9a6a', accent: '#32ff70', border: 'rgba(50,255,112,0.14)', shadow: 'rgba(0,0,0,0.28)',
  },
  'matrix-blue': {
    themeColor: '#071019', bg: '#06090d', panel: '#0b1220', card: '#09101a', cardHover: '#122031', text: '#e6f5ff', textDim: '#6b91aa', accent: '#54acff', border: 'rgba(84,172,255,0.14)', shadow: 'rgba(0,0,0,0.25)',
  },
  'matrix-purple': {
    themeColor: '#100815', bg: '#09070d', panel: '#130d1d', card: '#100a18', cardHover: '#1a1128', text: '#f5e9ff', textDim: '#9a72b4', accent: '#b85cff', border: 'rgba(184,92,255,0.14)', shadow: 'rgba(0,0,0,0.25)',
  },
  'matrix-amber': {
    themeColor: '#130d06', bg: '#0d0a05', panel: '#1a1309', card: '#151007', cardHover: '#21170b', text: '#fff5dd', textDim: '#b39355', accent: '#ffbf40', border: 'rgba(255,191,64,0.14)', shadow: 'rgba(0,0,0,0.25)',
  },
  'matrix-orange': {
    themeColor: '#140a06', bg: '#0d0805', panel: '#1b1009', card: '#160d07', cardHover: '#22130c', text: '#fff0e6', textDim: '#b98465', accent: '#ff8a3d', border: 'rgba(255,138,61,0.14)', shadow: 'rgba(0,0,0,0.25)',
  },
  'dark-grey': {
    themeColor: '#0b0b0b', bg: '#090909', panel: '#141414', card: '#101010', cardHover: '#191919', text: '#ededed', textDim: '#9a9a9a', accent: '#b8b8b8', border: 'rgba(255,255,255,0.12)', shadow: 'rgba(0,0,0,0.25)',
  },
  'dark-red': {
    themeColor: '#0d0708', bg: '#0b0607', panel: '#170d0e', card: '#130b0c', cardHover: '#1d1113', text: '#f0e0dc', textDim: '#b07070', accent: '#e05555', border: 'rgba(220,80,70,0.16)', shadow: 'rgba(0,0,0,0.3)',
  },
  nord: {
    themeColor: '#2e3440', bg: '#2e3440', panel: '#3b4252', card: '#434c5e', cardHover: '#4c566a', text: '#eceff4', textDim: '#a7b1c2', accent: '#88c0d0', border: 'rgba(136,192,208,0.2)', shadow: 'rgba(0,0,0,0.25)',
  },
  dark: {
    themeColor: '#1d2024', bg: '#1d2024', panel: '#263238', card: '#2c3540', cardHover: '#33404d', text: '#dbe5ec', textDim: '#8a9baa', accent: '#6c9eff', border: 'rgba(255,255,255,0.08)', shadow: 'rgba(0,0,0,0.24)',
  },
  light: {
    themeColor: '#f0f4f8', bg: '#edf2f7', panel: '#f8fafc', card: '#ffffff', cardHover: '#f5f7fb', text: '#22303c', textDim: '#5f7082', accent: '#0066cc', border: 'rgba(15,23,42,0.08)', shadow: 'rgba(15,23,42,0.08)',
  },
  dracula: {
    themeColor: '#282a36', bg: '#282a36', panel: '#303341', card: '#363a49', cardHover: '#414558', text: '#f8f8f2', textDim: '#b6bac6', accent: '#8be9fd', border: 'rgba(139,233,253,0.14)', shadow: 'rgba(0,0,0,0.28)',
  },
  'oled-dark': {
    themeColor: '#000000', bg: '#000000', panel: '#0f2051', card: '#0b0b0b', cardHover: '#141414', text: '#dddddd', textDim: '#777777', accent: '#788bc3', border: '#3d444e', shadow: 'rgba(0,0,0,0.35)',
  },
  'solarized-light': {
    themeColor: '#fdf6e3', bg: '#fdf6e3', panel: '#eee8d5', card: '#fdf6e3', cardHover: '#eee8d5', text: '#657b83', textDim: '#839496', accent: '#268bd2', border: '#eee8d5', shadow: 'rgba(0,43,54,0.18)',
  },
  'solarized-dark': {
    themeColor: '#002b36', bg: '#002b36', panel: '#073642', card: '#002b36', cardHover: '#073642', text: '#839496', textDim: '#657b83', accent: '#268bd2', border: '#586e75', shadow: 'rgba(0,0,0,0.28)',
  },
  'aritim-dark': {
    themeColor: '#10151a', bg: '#10151a', panel: '#141a21', card: '#141a21', cardHover: '#1b2430', text: '#d3dae3', textDim: '#666a73', accent: '#5a95c5', border: '#141a21', shadow: 'rgba(0,0,0,0.34)',
  },
};

const WEB_THEME_ALIASES = {
  amber: 'matrix-amber',
  oled: 'oled-dark',
};

function normalizeTheme(theme) {
  const resolved = WEB_THEME_ALIASES[theme] || theme;
  return WEB_THEMES[resolved] ? resolved : 'matrix';
}

const WEB_THEME_OPTIONS = [
  ['matrix', 'Matrix'],
  ['matrix-blue', 'Matrix Blue'],
  ['matrix-purple', 'Matrix Purple'],
  ['matrix-amber', 'Matrix Amber'],
  ['matrix-orange', 'Matrix Orange'],
  ['dark-grey', 'Dark Grey'],
  ['dark-red', 'Dark Red'],
  ['nord', 'Nord'],
  ['dark', 'Dark'],
  ['light', 'Light'],
  ['dracula', 'Dracula'],
  ['oled-dark', 'OLED Dark'],
  ['solarized-light', 'Solarized Light'],
  ['solarized-dark', 'Solarized Dark'],
  ['aritim-dark', 'Aritim Dark'],
];

function countLabel(count, singular) {
  return `${count} ${singular}${count === 1 ? '' : 's'}`;
}

function describeItems(items) {
  const folders = items.filter((item) => item.type === 'folder').length;
  const comics = items.filter((item) => item.type === 'comic').length;
  const parts = [];
  if (folders) parts.push(countLabel(folders, 'folder'));
  if (comics) parts.push(countLabel(comics, 'comic'));
  return parts.join(' · ') || 'Empty';
}

function renderThemePicker(theme) {
  const activeTheme = normalizeTheme(theme);
  return `<label class="theme-control"><span>Theme</span><select data-theme-picker>${WEB_THEME_OPTIONS.map(([value, label]) => `<option value="${value}"${activeTheme === value ? ' selected' : ''}>${label}</option>`).join('')}</select></label>`;
}

function renderLogoutButton() {
  if (!BASIC_AUTH_ENABLED) return '';
  return `<a class="logout-button" href="/logout">Logout</a>`;
}

function renderThemeCss() {
  return Object.entries(WEB_THEMES).map(([name, colors]) => `body.theme-${name}, html.theme-${name} { --theme-color:${colors.themeColor}; --bg:${colors.bg}; --bg-panel:${colors.panel}; --bg-card:${colors.card}; --bg-card-hover:${colors.cardHover}; --text:${colors.text}; --text-dim:${colors.textDim}; --accent:${colors.accent}; --border:${colors.border}; --shadow:${colors.shadow}; --reader-toolbar-bg:color-mix(in srgb, ${colors.panel} 92%, transparent); --reader-chrome-bg:color-mix(in srgb, ${colors.panel} 86%, transparent); --reader-chrome-bg-soft:color-mix(in srgb, ${colors.panel} 80%, transparent); --reader-button-bg:color-mix(in srgb, ${colors.cardHover} 84%, ${colors.accent} 16%); --reader-button-secondary-bg:color-mix(in srgb, ${colors.card} 84%, ${colors.accent} 16%); --reader-button-active-bg:color-mix(in srgb, ${colors.accent} 70%, ${colors.card} 30%); --reader-button-text:${colors.text}; --reader-toolbar-border:${colors.border}; --reader-text-dim:${colors.textDim}; --reader-range-accent:${colors.accent}; color-scheme:${name === 'light' ? 'light' : 'dark'}; }`).join('\n');
}

function renderSearchForm(selectedLibrary, searchQuery) {
  if (!selectedLibrary) {
    return '';
  }

  const action = `/libraries/${encodeURIComponent(selectedLibrary.id)}/folders/${encodeURIComponent(ROOT_FOLDER_ID)}`;
  return `<form class="search-form" action="${action}" method="get"><input class="search-input" type="search" name="q" value="${escapeHtml(searchQuery || '')}" placeholder="Search ${escapeHtml(selectedLibrary.name)}" aria-label="Search this library"><button class="search-button" type="submit">Search</button>${searchQuery ? `<a class="search-clear" href="${action}">Clear</a>` : ''}</form>`;
}

function pageTemplate({ libraries, selectedLibrary, items, currentFolderId, breadcrumbs, error, librarySummaries = {}, heading = '', theme = 'matrix', searchQuery = '', searchResults = false, escapeUrl = null }) {
  const activeTheme = normalizeTheme(theme);
  const libraryLinks = libraries.map((library) => {
    const isActive = selectedLibrary && String(selectedLibrary.id) === String(library.id);
    return `<li><a href="/libraries/${encodeURIComponent(library.id)}/folders/${encodeURIComponent(ROOT_FOLDER_ID)}"${isActive ? ' aria-current="page"' : ''}>${escapeHtml(library.name)}</a></li>`;
  }).join('');

  const libraryCards = libraries.map((library) => {
    const summary = librarySummaries[String(library.id)] || null;
    const covers = summary ? summary.covers : [];
    return `
      <a class="library-card" href="/libraries/${encodeURIComponent(library.id)}/folders/${encodeURIComponent(ROOT_FOLDER_ID)}">
        <div class="library-card-media">${covers.length ? covers.map((url) => `<img src="${url}" alt="" loading="lazy">`).join('') : `<div class="library-card-placeholder" aria-hidden="true">${escapeHtml((library.name || 'Library').slice(0, 1).toUpperCase())}</div>`}</div>
        <div class="library-card-body">
          <div class="library-card-title">${escapeHtml(library.name || 'Unnamed library')}</div>
          <div class="library-card-meta">${summary ? summary.label : ''}</div>
        </div>
      </a>`;
  }).join('');

  const titles = cleanTitles(items.map((item) => item.folder_name || item.file_name || ''));
  const contentTiles = items.map((item, index) => {
    const fullName = escapeHtml(item.folder_name || item.file_name || '');
    const { title: shortTitle, years } = titles[index];
    const coverUrl = getCoverUrl(item);
    const thumbnail = coverUrl
      ? `<img class="tile-cover" src="${coverUrl}" alt="" loading="lazy">`
      : `<div class="tile-cover tile-placeholder" aria-hidden="true">${item.type === 'folder' ? 'Folder' : 'Comic'}</div>`;

    if (item.type === 'folder') {
      return `
        <a class="content-tile folder-tile" href="/libraries/${encodeURIComponent(item.library_id)}/folders/${encodeURIComponent(item.id)}">
          <div class="tile-media">${thumbnail}</div>
          <div class="tile-body">
            <div class="tile-title" title="${fullName}">${escapeHtml(shortTitle || 'Unnamed folder')}</div>
            <div class="tile-meta">${[countLabel(Number(item.num_children) || 0, 'item'), years].filter(Boolean).join(' · ')}</div>
          </div>
        </a>`;
    }

    const readerLink = `/libraries/${encodeURIComponent(item.library_id)}/comics/${encodeURIComponent(item.id)}`;
    const downloadLink = getComicDownloadUrl(item);
    return `
      <article class="content-tile comic-tile">
        <a class="tile-media" href="${readerLink}">${thumbnail}</a>
        <div class="tile-body">
          <a class="tile-title" href="${readerLink}" title="${fullName}">${escapeHtml(item.title || shortTitle || 'Untitled comic')}</a>
          <div class="tile-foot">
            <div class="tile-meta">${[years, item.num_pages ? countLabel(item.num_pages, 'page') : ''].filter(Boolean).join(' · ')}</div>
            <a class="tile-download" href="${downloadLink}" title="Download" aria-label="Download ${escapeHtml(item.title || shortTitle)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></a>
          </div>
        </div>
      </article>`;
  }).join('');

  const breadcrumbHtml = breadcrumbs && breadcrumbs.length > 0
    ? `<nav class="breadcrumbs">${breadcrumbs.map((crumb) => crumb.link ? `<a href="${crumb.link}">${escapeHtml(crumb.label)}</a>` : `<span>${escapeHtml(crumb.label)}</span>`).join(' <span class="sep">›</span> ')}</nav>`
    : '';
  const searchForm = renderSearchForm(selectedLibrary, searchQuery);
  const selectedLibraryHint = searchResults
    ? (items.length > 0 ? describeItems(items) + ' found' : 'Nothing matched in this library.')
    : describeItems(items);
  const resultsLabel = searchResults ? `<div class="section-label">Search results for “${escapeHtml(searchQuery)}”</div>` : '';

  return `<!doctype html>
<html lang="en">
  <head>
    ${pageHead('YACReaderWeb', WEB_THEMES[activeTheme].themeColor)}
    <style>
      :root { font-family: system-ui, sans-serif; color-scheme: dark; }
      body { margin: 0; background: var(--bg); color: var(--text); transition: background 160ms ease, color 160ms ease; }
      ${renderThemeCss()}
      * { box-sizing: border-box; }
      a { color: inherit; text-decoration: none; }
      .shell { min-height: 100vh; display: grid; grid-template-columns: 280px 1fr; }
      .shell-sidebar { background: linear-gradient(180deg, var(--bg-panel), color-mix(in srgb, var(--bg-panel) 86%, var(--bg) 14%)); border-right: 1px solid var(--border); padding: 20px; }
      .shell-main { padding: 24px; min-width: 0; }
      .brand { margin: 0 0 20px; font-size: 22px; line-height: 1.1; letter-spacing: -0.01em; }
      .theme-control { display:flex; flex-direction:column; gap:6px; margin-bottom:20px; color: var(--text-dim); font-size:13px; }
      .theme-control select { border:1px solid var(--border); background: var(--bg-card); color: var(--text); border-radius: 12px; padding: 10px 12px; }
      .logout-button { display:inline-flex; align-items:center; justify-content:center; border-radius: 12px; padding: 10px 14px; border:1px solid var(--border); background: var(--bg-card); color: var(--text); font-size:13px; font-weight:700; }
      .shell-sidebar .logout-button { margin-bottom: 20px; width: 100%; }
      .library-nav-title { font-size:12px; text-transform:uppercase; letter-spacing:0.08em; color: var(--text-dim); margin: 0 0 10px; }
      .library-nav { list-style:none; padding:0; margin:0; display:flex; flex-direction:column; gap:8px; }
      .library-nav a { display:block; padding:10px 12px; border-radius: 12px; color: var(--text-dim); background: transparent; border: 1px solid transparent; }
      .library-nav a[aria-current="page"] { color: var(--text); background: var(--bg-card); border-color: var(--border); }
      .library-nav a:hover { background: var(--bg-card); color: var(--text); }
      .hero { display:flex; justify-content:space-between; align-items:flex-start; gap:20px; margin-bottom:24px; }
      .hero h2 { margin:0 0 6px; font-size: clamp(24px, 3vw, 34px); line-height:1.1; letter-spacing: -0.02em; overflow-wrap: anywhere; }
      .hero p { margin:0; color: var(--text-dim); max-width: 720px; }
      .hero-copy { display:flex; flex-direction:column; gap:14px; max-width: 720px; }
      .hint { color: var(--text-dim); }
      .error { margin-bottom:16px; padding:14px 16px; border:1px solid color-mix(in srgb, #ef4444 45%, transparent); border-radius:16px; background: color-mix(in srgb, #7f1d1d 55%, transparent); color: #fecaca; }
      .breadcrumbs { margin-bottom: 18px; color: var(--text-dim); }
      .breadcrumbs a { color: var(--accent); }
      .breadcrumbs .sep { margin: 0 8px; color: var(--text-dim); }
      .search-form { display:flex; align-items:center; gap:10px; width:min(100%, 720px); }
      .search-input { flex:1 1 auto; min-width:0; border:1px solid var(--border); background: var(--bg-card); color: var(--text); border-radius: 14px; padding: 12px 14px; font: inherit; }
      .search-button, .search-clear { display:inline-flex; align-items:center; justify-content:center; border-radius: 14px; padding: 12px 16px; border:1px solid var(--border); background: var(--accent); color: color-mix(in srgb, black 75%, white); font: inherit; font-weight:700; }
      .search-clear { background: var(--bg-card); color: var(--text); }
      .library-grid, .content-grid { display:grid; gap:18px; }
      .library-grid { grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); }
      .content-grid { grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); }
      .library-card, .content-tile { background: var(--bg-card); border: 1px solid var(--border); border-radius: 14px; overflow:hidden; box-shadow: 0 8px 20px var(--shadow); transition: transform 140ms ease, background 140ms ease, border-color 140ms ease; }
      .library-card:hover, .content-tile:hover { transform: translateY(-2px); background: var(--bg-card-hover); }
      .library-card-media { display:flex; gap:2px; aspect-ratio: 16 / 9; background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 28%, var(--bg-card)), var(--bg-card)); }
      .library-card-media img { flex:1 1 0; min-width:0; height:100%; object-fit:cover; object-position: top; }
      .library-card-placeholder { width:100%; }
      .tile-cover { width:100%; height:100%; display:block; object-fit:cover; }
      .library-card-placeholder, .tile-placeholder { display:flex; align-items:center; justify-content:center; color: var(--text); font-weight:700; font-size: clamp(24px, 4vw, 34px); }
      .library-card-body, .tile-body { padding: 12px 14px; }
      .library-card-title, .tile-title { display:block; font-size:15px; font-weight:600; line-height:1.3; color: var(--text); }
      .tile-title { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; overflow-wrap:anywhere; }
      .library-card-meta, .tile-meta { margin-top:4px; color: var(--text-dim); font-size:13px; }
      .tile-media { display:block; aspect-ratio: 2 / 3; background: color-mix(in srgb, var(--bg-card) 84%, black); }
      .tile-foot { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-top:2px; min-height:32px; }
      .tile-foot .tile-meta { margin:0; }
      .tile-download { display:grid; place-items:center; width:32px; height:32px; margin-right:-6px; border-radius:8px; color: var(--text-dim); flex-shrink:0; }
      .tile-download svg { width:18px; height:18px; }
      .tile-download:hover { color: var(--text); background: var(--bg-card-hover); }
      a:focus-visible, summary:focus-visible, button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .row-title { margin: 0 0 14px; font-size: 20px; line-height:1.2; }
      #continue-reading { margin-bottom: 32px; }
      .continue-row { display:flex; gap:16px; overflow-x:auto; padding-bottom:8px; scroll-snap-type: x proximity; }
      .continue-card { flex: 0 0 140px; scroll-snap-align: start; }
      .continue-card .tile-media { border-radius: 10px 10px 0 0; overflow:hidden; }
      .continue-card .tile-title { margin-top:8px; font-size:14px; }
      .continue-progress { height:4px; background: var(--border); }
      .continue-progress span { display:block; height:100%; background: var(--accent); }
      .section-label { margin: 0 0 14px; color: var(--text-dim); font-size:12px; text-transform: uppercase; letter-spacing: 0.08em; }
      .mobile-topbar { display:none; }
      @media (max-width: 900px) {
        .shell { grid-template-columns: 1fr; }
        .shell-sidebar { display:none; }
        .shell-main { padding: calc(18px + var(--safe-area-top) + var(--mobile-pwa-top-offset)) 18px calc(18px + var(--safe-area-bottom)); }
        .mobile-topbar { display:flex; align-items:center; justify-content:space-between; margin-bottom:16px; }
        .mobile-topbar .brand { margin:0; }
        .mobile-menu { position:relative; }
        .mobile-menu summary { display:grid; place-items:center; width:44px; height:44px; margin:-6px -10px -6px 0; border-radius:12px; cursor:pointer; list-style:none; }
        .mobile-menu summary::-webkit-details-marker { display:none; }
        .mobile-menu summary svg { width:24px; height:24px; }
        .mobile-menu-panel { position:absolute; right:0; top:48px; z-index:10; width:min(280px, calc(100vw - 36px)); padding:16px; border-radius:16px; background: var(--bg-panel); border:1px solid var(--border); box-shadow: 0 18px 40px rgba(0,0,0,0.5); }
        .mobile-menu-panel .library-nav { margin-bottom:16px; }
        .mobile-menu-panel .theme-control { margin:0; }
        .mobile-menu-panel .logout-button { margin-top:12px; width:100%; }
      }
      @media (max-width: 640px) {
        .library-grid, .content-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
        .hero { margin-bottom:18px; }
        .hero, .hero-copy { width:100%; }
        .search-input { font-size:16px; }
        .breadcrumbs { margin-bottom:12px; font-size:14px; }
        .library-card-media { aspect-ratio: 4 / 3; }
        .library-card-media img:nth-child(n+3) { display:none; }
        .continue-card { flex-basis: 116px; }
      }
    </style>
  </head>
  <body class="theme-${escapeHtml(activeTheme)}">
    <script>
      if ('serviceWorker' in navigator) navigator.serviceWorker.register('/service-worker.js').catch(() => {});
      (function(){
        var key='yacreaderweb-theme';
        var saved=localStorage.getItem(key);
        var body=document.body;
        var currentTheme='${activeTheme}';
        function getPickers(){return Array.from(document.querySelectorAll('[data-theme-picker]'))}
        function normalizeTheme(theme){var aliases=${JSON.stringify(WEB_THEME_ALIASES)};var themes=${JSON.stringify(Object.keys(WEB_THEMES))};var resolved=aliases[theme]||theme;return themes.indexOf(resolved)!==-1?resolved:'matrix'}
        function syncThemeColor(){var meta=document.querySelector('meta[name="theme-color"]');if(!meta)return;var color=getComputedStyle(body).getPropertyValue('--theme-color').trim();if(color)meta.setAttribute('content', color)}
        function setTheme(theme){theme=normalizeTheme(theme);currentTheme=theme;body.className='theme-'+theme;localStorage.setItem(key, theme);syncThemeColor();getPickers().forEach(function(picker){if(picker.value!==theme)picker.value=theme})}
        if(saved) setTheme(saved); else setTheme(currentTheme);
        window.addEventListener('DOMContentLoaded', function(){getPickers().forEach(function(picker){picker.onchange=function(){setTheme(this.value)}}); getPickers().forEach(function(picker){if(picker.value!==currentTheme)picker.value=currentTheme}); syncThemeColor();});
      })();
    </script>
    ${escapeUrl ? `<script>
      window.addEventListener('keydown', function(e){
        if (e.key !== 'Escape' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (!window.matchMedia('(min-width: 901px)').matches) return;
        window.location.href = ${JSON.stringify(escapeUrl)};
      });
    </script>` : ''}
    <main class="shell">
      <aside class="shell-sidebar">
        <h1 class="brand"><a href="/">YACReaderWeb</a></h1>
        ${renderThemePicker(activeTheme)}
        ${renderLogoutButton()}
        <div class="library-nav-title">Libraries</div>
        <ul class="library-nav">${libraryLinks || '<li class="hint">No libraries found</li>'}</ul>
      </aside>
      <section class="shell-main">
        <div class="mobile-topbar">
          <h1 class="brand"><a href="/">YACReaderWeb</a></h1>
          <details class="mobile-menu">
            <summary aria-label="Menu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></summary>
            <div class="mobile-menu-panel">
              <div class="library-nav-title">Libraries</div>
              <ul class="library-nav">${libraryLinks}</ul>
              ${renderThemePicker(activeTheme)}
              ${renderLogoutButton()}
            </div>
          </details>
        </div>
        ${selectedLibrary ? `${breadcrumbHtml}<div class="hero"><div class="hero-copy"><div><h2>${escapeHtml(heading || selectedLibrary.name)}</h2><p>${escapeHtml(selectedLibraryHint)}</p></div>${searchForm}</div></div>${resultsLabel}${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}<div class="content-grid">${contentTiles || `<div class="hint">${searchResults ? 'No matches found' : 'This folder is empty'}</div>`}</div>` : `${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}<section id="continue-reading" hidden><h2 class="row-title">Continue reading</h2><div class="continue-row"></div></section><h2 class="row-title">Your libraries</h2><div class="library-grid">${libraryCards || '<div class="hint">No libraries found</div>'}</div>`}
      </section>
    </main>
    ${selectedLibrary ? '' : `<script>
      // Reading progress lives in this browser, so the row is built here.
      (function(){
        try {
          var recent = JSON.parse(localStorage.getItem('yacreaderweb_recent') || '[]');
          if (!Array.isArray(recent) || !recent.length) return;
          var section = document.getElementById('continue-reading');
          var row = section.querySelector('.continue-row');
          function add(parent, tag, className, text) {
            var el = document.createElement(tag);
            el.className = className;
            if (text) el.textContent = text;
            parent.appendChild(el);
            return el;
          }
          recent.forEach(function(item){
            var lib = encodeURIComponent(item.libraryId);
            var card = add(row, 'a', 'continue-card');
            card.href = '/libraries/' + lib + '/comics/' + encodeURIComponent(item.comicId);
            card.title = item.title || '';
            var media = add(card, 'div', 'tile-media');
            if (item.coverHash) {
              var img = add(media, 'img', 'tile-cover');
              img.alt = '';
              img.src = '/covers/' + lib + '/' + encodeURIComponent(item.coverHash) + '.jpg';
            }
            var track = add(card, 'div', 'continue-progress');
            add(track, 'span', '').style.width = Math.max(3, Math.min(100, Math.round((item.page + 1) / item.total * 100))) + '%';
            add(card, 'div', 'tile-title', item.title || 'Comic');
            add(card, 'div', 'tile-meta', 'Page ' + item.page + ' of ' + (item.total - 1));
          });
          section.hidden = false;
        } catch (error) {}
      })();
    </script>`}
  </body>
</html>`;
}

function sendHtml(res, statusCode, html) {
  res.writeHead(statusCode, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

function sendRedirect(res, location) {
  res.writeHead(302, { Location: location });
  res.end();
}

async function renderHome(req, res, selectedLibraryId = null, currentFolderId = ROOT_FOLDER_ID) {
  const requestId = getRequestId(req, res);
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const searchQuery = (urlObj.searchParams.get('q') || '').trim();

  try {
    const libraries = await fetchJson('/v2/libraries', requestId);
    // Covers and counts are only shown on the home page.
    const summaryEntries = selectedLibraryId ? [] : await Promise.all(libraries.map(async (library) => {
      try {
        const rootItems = await fetchJson(`/v2/library/${encodeURIComponent(library.id)}/folder/${encodeURIComponent(ROOT_FOLDER_ID)}/content`, requestId);
        return [String(library.id), {
          label: describeItems(rootItems),
          covers: rootItems.map(getCoverUrl).filter(Boolean).slice(0, 3),
        }];
      } catch {
        return [String(library.id), null];
      }
    }));
    const librarySummaries = Object.fromEntries(summaryEntries);
    let heading = '';
    let selectedLibrary = null;
    let items = [];
    let breadcrumbs = [];
    let escapeUrl = null;

    if (selectedLibraryId) {
      selectedLibrary = libraries.find((library) => String(library.id) === String(selectedLibraryId)) || null;
      if (selectedLibrary) {
        if (searchQuery) {
          items = await fetchJson(`/v2/library/${encodeURIComponent(selectedLibrary.id)}/search`, requestId, {
            method: 'POST',
            headers: {
              'content-type': 'application/json'
            },
            body: JSON.stringify({ query: searchQuery })
          });
        } else {
          items = await fetchJson(`/v2/library/${encodeURIComponent(selectedLibrary.id)}/folder/${encodeURIComponent(currentFolderId)}/content`, requestId);
        }

        breadcrumbs = [{ label: 'Home', link: '/' }];

        if (currentFolderId === ROOT_FOLDER_ID) {
          breadcrumbs.push({ label: selectedLibrary.name, link: null });
        } else {
          breadcrumbs.push({ label: selectedLibrary.name, link: `/libraries/${encodeURIComponent(selectedLibrary.id)}/folders/${encodeURIComponent(ROOT_FOLDER_ID)}` });
        }

        if (searchQuery) {
          breadcrumbs.push({ label: 'Search', link: null });
        } else if (currentFolderId && currentFolderId !== ROOT_FOLDER_ID) {
          try {
            const folder = await fetchJson(`/v2/library/${encodeURIComponent(selectedLibrary.id)}/folder/${encodeURIComponent(currentFolderId)}/metadata`, requestId);
            heading = cleanTitle(folder.folder_name).title;
          } catch {
            // Older servers have no folder metadata; fall back to the library name.
          }
          breadcrumbs.push({ label: heading || 'Folder', link: null });
        }

        escapeUrl = currentFolderId && currentFolderId !== ROOT_FOLDER_ID
          ? `/libraries/${encodeURIComponent(selectedLibrary.id)}/folders/${encodeURIComponent(ROOT_FOLDER_ID)}`
          : '/';
      }
    }

    sendHtml(res, 200, pageTemplate({
      libraries,
      selectedLibrary,
      items,
      currentFolderId,
      breadcrumbs,
      librarySummaries,
      heading,
      searchQuery,
      searchResults: Boolean(searchQuery),
      escapeUrl,
      error: selectedLibraryId && !selectedLibrary ? `Library ${selectedLibraryId} was not found.` : null
    }));
  } catch (error) {
    sendHtml(res, 502, pageTemplate({
      libraries: [],
      selectedLibrary: null,
      items: [],
      currentFolderId,
      breadcrumbs: [],
      librarySummaries: {},
      searchQuery,
      searchResults: Boolean(searchQuery),
      escapeUrl: null,
      error: error.message
    }));
  }
}

async function proxyCover(req, res, libraryId, coverPath) {
  const requestId = getRequestId(req, res);
  const upstreamPath = `/v2/library/${encodeURIComponent(libraryId)}/cover/${coverPath.split('/').map(encodeURIComponent).join('/')}`;
  const url = new URL(upstreamPath, YACR_SERVER_URL);

  try {
    const response = await fetch(url, {
      headers: {
        'x-request-id': requestId
      }
    });

    if (!response.ok) {
      res.writeHead(response.status, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Cover not found');
      return;
    }

    const contentType = response.headers.get('content-type') || 'image/jpeg';
    const body = Buffer.from(await response.arrayBuffer());
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=2592000'
    });
    res.end(body);
  } catch (error) {
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Could not load cover: ${error.message}`);
  }
}

async function renderComicReader(req, res, libraryId, comicId) {
  const requestId = getRequestId(req, res);
  const urlObj = new URL(req.url, `http://${req.headers.host}`);
  const pageParam = urlObj.searchParams.get('page');
  const spreadParam = urlObj.searchParams.get('spread');
  const zoomParam = urlObj.searchParams.get('zoom');
  const pinParam = urlObj.searchParams.get('pin');
  const resumeParam = urlObj.searchParams.get('resume');
  const overlayParam = urlObj.searchParams.get('overlay');
  const animParam = urlObj.searchParams.get('anim');
  const rtlParam = urlObj.searchParams.get('rtl');
  const modeParam = urlObj.searchParams.get('mode');
  const requestedPage = parseInt(pageParam || '0', 10) || 0;
  const spreadMode = spreadParam === '1' || spreadParam === 'true';
  const initialToolbarPinned = !(pinParam === '0' || pinParam === 'false');
  const allowResume = !(resumeParam === '0' || resumeParam === 'false');
  const parsedZoomLevel = Number.parseInt(zoomParam || '', 10);
  const initialZoomLevel = Math.max(100, Math.min(Number.isFinite(parsedZoomLevel) ? parsedZoomLevel : 100, 300));
  const initialOverlay = !(overlayParam === '0' || overlayParam === 'false');
  const initialAnim = !(animParam === '0' || animParam === 'false');
  const initialRtl = rtlParam === '1' || rtlParam === 'true';
  const initialMode = modeParam === 'vertical' ? 'vertical' : 'page';
  const hasExplicitPage = pageParam !== null;
  const hasExplicitSpread = spreadParam !== null;
  const hasExplicitZoom = zoomParam !== null;
  const hasExplicitOverlay = overlayParam !== null;
  const hasExplicitAnim = animParam !== null;
  const hasExplicitRtl = rtlParam !== null;
  const hasExplicitMode = modeParam !== null;

  try {
    const comicInfo = await fetchJson(`/v2/library/${encodeURIComponent(libraryId)}/comic/${encodeURIComponent(comicId)}/fullinfo`, requestId);
    await fetch(new URL(`/v2/library/${encodeURIComponent(libraryId)}/comic/${encodeURIComponent(comicId)}/remote`, YACR_SERVER_URL), {
      headers: { 'x-request-id': requestId }
    });

    const totalContentPages = comicInfo.num_pages || 1;
    const totalDisplayPages = totalContentPages;
    const safePage = Math.max(0, Math.min(requestedPage, totalDisplayPages - 1));
    const coverHash = comicInfo.hash || '';
    const toolbarStorageKey = `webreader_toolbar_pinned_${libraryId}_${comicId}`;
    const displayTitle = comicInfo.title || cleanTitle(comicInfo.file_name).title || 'Comic';
    const title = escapeHtml(displayTitle);
    const pageLabel = `${safePage === 0 ? 'Cover' : `Page ${safePage}`} / ${totalDisplayPages}`;
    const defaultTheme = 'matrix';
    const parentFolderId = comicInfo.parent_id ? String(comicInfo.parent_id) : ROOT_FOLDER_ID;
    const escapeUrl = parentFolderId && parentFolderId !== ROOT_FOLDER_ID
      ? `/libraries/${encodeURIComponent(libraryId)}/folders/${encodeURIComponent(parentFolderId)}`
      : `/libraries/${encodeURIComponent(libraryId)}/folders/${encodeURIComponent(ROOT_FOLDER_ID)}`;

    const html = `<!doctype html>
<html lang="en">
<head>
    ${pageHead(`${title} - YACReaderWeb`)}
  <style>
    :root { color-scheme: dark; font-family: system-ui, sans-serif; }
    ${renderThemeCss()}
    *, *::before, *::after { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; background: #000; color: var(--text); overflow: hidden; }
    body { display: flex; flex-direction: column; }
    #app { display: contents; }
    .loading-ring {
      width: min(24vw, 176px);
      height: min(24vw, 176px);
      border-radius: 999px;
      border: min(1.8vw, 14px) solid rgba(255, 255, 255, 0.26);
      border-top-color: rgba(255, 255, 255, 1);
      border-right-color: rgba(255, 255, 255, 0.92);
      box-shadow: 0 12px 36px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(255, 255, 255, 0.08);
      animation: spin 1s linear infinite, loading-ring-in 150ms ease 200ms both;
    }
    .loading-ring { position: relative; }
    .loading-ring::before {
      content: '';
      position: absolute;
      inset: -30vmax;
      z-index: -1;
      border-radius: 50%;
      background: radial-gradient(closest-side, color-mix(in srgb, var(--reader-toolbar-bg) 36%, transparent), transparent);
    }
    @keyframes loading-ring-in {
      from { opacity: 0; }
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    @keyframes page-enter-next {
      from { transform: translateX(14%); opacity: 0; }
      to { transform: none; opacity: 1; }
    }
    @keyframes page-enter-prev {
      from { transform: translateX(-14%); opacity: 0; }
      to { transform: none; opacity: 1; }
    }
    @keyframes page-exit-next {
      from { transform: none; opacity: 1; }
      to { transform: translateX(-14%); opacity: 0; }
    }
    @keyframes page-exit-prev {
      from { transform: none; opacity: 1; }
      to { transform: translateX(14%); opacity: 0; }
    }
    @keyframes page-exit-fade {
      from { opacity: 1; }
      to { opacity: 0; }
    }
    .page-exit-fade { animation: page-exit-fade 250ms ease both; }
    .page-enter-next { animation: page-enter-next 500ms ease both; }
    .page-enter-prev { animation: page-enter-prev 500ms ease both; }
    .page-exit-next { animation: page-exit-next 500ms ease both; }
    .page-exit-prev { animation: page-exit-prev 500ms ease both; }
    @media (prefers-reduced-motion: reduce) {
      .page-enter-next, .page-enter-prev, .page-exit-next, .page-exit-prev, .page-exit-fade { animation: none; }
    }
    :root { --reader-toolbar-h: 36px; }
    .ic { width: 16px; height: 16px; display: block; flex-shrink: 0; }
    .rb {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      flex-shrink: 0;
      min-width: 28px;
      height: 26px;
      padding: 0 8px;
      border: none;
      border-radius: 6px;
      color: var(--reader-button-text);
      font: 500 12px system-ui, sans-serif;
      text-decoration: none;
      cursor: pointer;
    }
    .rb:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    .rb-primary { background: var(--reader-button-bg); }
    .rb-secondary { background: var(--reader-button-secondary-bg); }
    .rb-active { background: var(--reader-button-active-bg); }
    #load-error {
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      z-index: 21;
      width: max-content;
      max-width: calc(100vw - 32px);
      padding: 20px 24px;
      border-radius: 14px;
      background: var(--bg-panel);
      border: 1px solid var(--reader-toolbar-border);
      box-shadow: 0 12px 30px rgba(0,0,0,0.5);
      text-align: center;
    }
    #load-error p, .v-error p { margin: 0 0 14px; }
    #load-error .rb, .v-error .rb { height: 36px; padding: 0 16px; font-size: 14px; }
    .v-error { padding: 48px 16px; text-align: center; }
    #toolbar #page-range {
      flex: 1.4;
      min-width: 80px;
      height: 16px;
      accent-color: var(--reader-range-accent);
    }
    @media (max-width: 640px) {
      :root { --reader-toolbar-h: 48px; }
      #toolbar { gap: 6px !important; }
      #toolbar .toolbar-title, #toolbar .toolbar-back span,
      #toolbar [data-action="spread"], #toolbar [data-action="fit"] { display: none !important; }
      #toolbar .rb { min-width: 36px; height: 36px; padding: 0; }
      #toolbar .ic { width: 20px; height: 20px; }
      #toolbar #page-range { flex: 1 1 0; min-width: 40px; }
      #toolbar .page-label { min-width: 0; }
      #reader-menu button { min-height: 44px; font-size: 14px; }
    }
    @media (max-width: 359px) {
      #toolbar { justify-content: space-between; }
      #toolbar #page-range { display: none; }
    }
    .page-label {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      min-width: 86px;
      color: var(--reader-text-dim);
      font-size: 13px;
      flex-shrink: 0;
    }
    #page-input {
      width: 3.4em;
      background: transparent;
      border: 1px solid transparent;
      color: inherit;
      text-align: right;
      font: inherit;
      padding: 1px 2px;
    }
    #page-input:hover, #page-input:focus {
      border-color: var(--reader-toolbar-border);
      border-radius: 4px;
      outline: none;
    }
    #page-range-wrap {
      position: fixed;
      top: calc(var(--safe-area-top, env(safe-area-inset-top, 0px)) + var(--mobile-pwa-top-offset, 0px));
      left: 0;
      right: 0;
      z-index: 18;
      height: 12px;
      display: flex;
      align-items: center;
    }
    #page-range-wrap #page-range {
      width: 100%;
      height: 12px;
      margin: 0;
      opacity: 0.78;
      accent-color: var(--reader-range-accent);
    }
    #reader-menu {
      position: fixed;
      top: calc(var(--safe-area-top, env(safe-area-inset-top, 0px)) + var(--mobile-pwa-top-offset, 0px) + var(--reader-toolbar-h) + 4px);
      right: 8px;
      z-index: 30;
      min-width: 228px;
      padding: 8px;
      border-radius: 10px;
      background: var(--reader-toolbar-bg);
      border: 1px solid var(--reader-toolbar-border);
      box-shadow: 0 12px 30px rgba(0,0,0,0.45);
      backdrop-filter: blur(12px);
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    #reader-menu button {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      background: transparent;
      color: var(--reader-button-text);
      border: none;
      border-radius: 6px;
      padding: 7px 8px;
      font-size: 12px;
      cursor: pointer;
      text-align: left;
    }
    #reader-menu button:hover,
    #reader-menu button.is-active {
      background: var(--reader-button-secondary-bg);
    }
    #reader-menu .menu-label {
      padding: 8px 8px 2px;
      color: var(--reader-text-dim);
      font-size: 11px;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    #reader-menu .menu-modes {
      display: flex;
      gap: 4px;
    }
    #reader-menu .menu-modes button {
      justify-content: center;
      flex: 1;
    }
    .v-page {
      background: rgba(255,255,255,0.03);
      flex-shrink: 0;
    }
  </style>
</head>
<body class="theme-${defaultTheme}">
  <svg width="0" height="0" style="position:absolute" aria-hidden="true">
      <symbol id="i-back" viewBox="0 0 24 24"><path d="M19 12H5m7-7-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></symbol>
      <symbol id="i-prev" viewBox="0 0 24 24"><path d="m15 5-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></symbol>
      <symbol id="i-next" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></symbol>
      <symbol id="i-more" viewBox="0 0 24 24"><path d="M5 12h.01M12 12h.01M19 12h.01" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></symbol>
      <symbol id="i-pin" viewBox="0 0 24 24"><path d="M12 17v5M9 3h6l-1 7 4 4v3H6v-3l4-4-1-7Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></symbol>
  </svg>
  <div id="app">${renderComicReaderShell({
    title,
    backUrl: `/libraries/${encodeURIComponent(libraryId)}/folders/1`,
    pageLabel,
    toolbarShown: initialToolbarPinned,
    toolbarPinned: initialToolbarPinned,
    zoom: initialZoomLevel,
    spread: spreadMode,
    totalDisplayPages,
    page: safePage,
    debug: DEBUG,
  })}</div>
  <script>
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/service-worker.js').catch(() => {});
    }
  </script>
  <script>
    (function(){
      var key='yacreaderweb-theme';
      var body=document.body;
      var root=document.documentElement;
      function normalizeTheme(theme){var aliases=${JSON.stringify(WEB_THEME_ALIASES)};var themes=${JSON.stringify(Object.keys(WEB_THEMES))};var resolved=aliases[theme]||theme;return themes.indexOf(resolved)!==-1?resolved:'${defaultTheme}'}
      function syncThemeColor(){var meta=document.querySelector('meta[name="theme-color"]');if(!meta)return;var color=getComputedStyle(body).getPropertyValue('--theme-color').trim();if(color)meta.setAttribute('content', color)}
      function setTheme(theme){theme=normalizeTheme(theme);var next='theme-'+theme;body.className=next;root.className=next;syncThemeColor()}
      try {
        var saved=localStorage.getItem(key) || '${defaultTheme}';
        setTheme(saved);
      } catch {
        setTheme('${defaultTheme}');
      }
      window.addEventListener('DOMContentLoaded', syncThemeColor);
    })();
  </script>
  <script>
    window.__COMIC__ = ${JSON.stringify({
      libraryId,
      comicId,
      totalContentPages,
      totalDisplayPages,
      coverHash,
      titleHtml: title,
      displayTitle,
      backUrl: `/libraries/${encodeURIComponent(libraryId)}/folders/1`,
      escapeUrl,
      toolbarKey: toolbarStorageKey,
      toolbarVisibleKey: `yacreaderweb_toolbar_visible_${libraryId}_${comicId}`,
      progressKey: 'yacreaderweb_progress_' + libraryId + '_' + comicId,
      initialPage: safePage,
      initialSpread: spreadMode,
      initialZoom: initialZoomLevel,
      initialToolbarPinned,
      initialOverlay,
      initialAnim,
      initialRtl,
      initialMode,
      debug: DEBUG,
      allowResume,
      hasExplicitPage,
      hasExplicitSpread,
      hasExplicitZoom,
      hasExplicitOverlay,
      hasExplicitAnim,
      hasExplicitRtl,
      hasExplicitMode,
    }).replaceAll('<', '\\u003c')};
  </script>
  <script src="/comic-reader.js"></script>
</body>
</html>`;

    sendHtml(res, 200, html);
  } catch (error) {
    sendHtml(res, 502, `<h1>Error</h1><p>${escapeHtml(error.message)}</p><a href="/">Back</a>`);
  }
}

async function proxyComicPage(req, res, libraryId, comicId, pageNum) {
  const requestId = getRequestId(req, res);
  const upstreamPageNum = Math.max(0, Number.parseInt(pageNum, 10) - 1);
  debugLog(`[proxyComicPage] library=${libraryId} comic=${comicId} page=${pageNum} upstreamPage=${upstreamPageNum} requestId=${requestId}`);
  try {
    const result = await fetchComicPageBuffer(libraryId, comicId, upstreamPageNum, requestId);
    res.writeHead(200, {
      'Content-Type': result.contentType,
      'Cache-Control': 'public, max-age=345600'
    });
    res.end(result.body);
  } catch (error) {
    res.writeHead(error.statusCode || 502, { 'Content-Type': 'text/plain' });
    res.end(error.message);
  }
}

async function fetchComicPageBuffer(libraryId, comicId, pageNum, requestId, options = {}) {
  const upstreamPath = `/v2/library/${encodeURIComponent(libraryId)}/comic/${encodeURIComponent(comicId)}/page/${pageNum}/remote`;
  const url = new URL(upstreamPath, YACR_SERVER_URL);

  const maxRetries = options.maxRetries || 8;
  let attempt = 0;

  while (attempt < maxRetries) {
    try {
      const response = await fetch(url, {
        headers: { 'x-request-id': requestId }
      });

      if (response.status === 200) {
        const contentType = response.headers.get('content-type') || 'image/jpeg';
        const body = Buffer.from(await response.arrayBuffer());
        return { contentType, body };
      }

      if (response.status === 412) {
        // Still opening or loading page
        attempt++;
        await new Promise(r => setTimeout(r, 600 * attempt));
        continue;
      }

      if (response.status >= 500) {
        attempt++;
        await new Promise(r => setTimeout(r, 600 * attempt));
        continue;
      }

      // If no comic is open in this session (404 from page controller), try to open it first
      if (response.status === 404) {
        const openUrl = new URL(`/v2/library/${encodeURIComponent(libraryId)}/comic/${encodeURIComponent(comicId)}/remote`, YACR_SERVER_URL);
        await fetch(openUrl, { headers: { 'x-request-id': requestId } });
        attempt++;
        await new Promise(r => setTimeout(r, 800));
        continue;
      }

      throw Object.assign(new Error(await response.text() || `Failed to load page: ${response.status} ${response.statusText}`), {
        statusCode: response.status
      });
    } catch (error) {
      attempt++;
      console.error(`[fetchComicPageBuffer] library=${libraryId} comic=${comicId} page=${pageNum} attempt=${attempt} error=${error.message}`);
      if (attempt >= maxRetries) {
        throw Object.assign(new Error(`Failed to load page: ${error.message}`), {
          statusCode: error.statusCode || 502
        });
      }
      await new Promise(r => setTimeout(r, 600 * attempt));
    }
  }

  throw Object.assign(new Error('Page still loading after retries'), { statusCode: 504 });
}

async function downloadComicCbz(req, res, libraryId, comicId) {
  const requestId = getRequestId(req, res);

  try {
    debugLog(`[downloadComicCbz] library=${libraryId} comic=${comicId} requestId=${requestId}`);
    const comicInfo = await fetchJson(`/v2/library/${encodeURIComponent(libraryId)}/comic/${encodeURIComponent(comicId)}/fullinfo`, requestId);
    await fetch(new URL(`/v2/library/${encodeURIComponent(libraryId)}/comic/${encodeURIComponent(comicId)}/remote`, YACR_SERVER_URL), {
      headers: { 'x-request-id': requestId }
    });
    const totalPages = Number.parseInt(comicInfo.num_pages || '0', 10) || 0;
    const zip = new JSZip();
    const baseName = String(comicInfo.file_name || comicInfo.title || `comic-${comicId}`).replace(/\.[^.]+$/, '');

    if (comicInfo.hash) {
      const coverResponse = await fetch(new URL(`/v2/library/${encodeURIComponent(libraryId)}/cover/${encodeURIComponent(comicInfo.hash)}.jpg`, YACR_SERVER_URL), {
        headers: { 'x-request-id': requestId }
      });

      if (coverResponse.ok) {
        zip.file('0000.jpg', Buffer.from(await coverResponse.arrayBuffer()));
      }
    }

    for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
      const pageName = String(pageIndex + 1).padStart(4, '0') + '.jpg';
      debugLog(`[downloadComicCbz] fetching page ${pageIndex + 1}/${totalPages} for comic=${comicId}`);
      const page = await fetchComicPageBuffer(libraryId, comicId, pageIndex, requestId, { maxRetries: 20 });
      zip.file(pageName, page.body);
    }

    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    res.writeHead(200, {
      'Content-Type': 'application/vnd.comicbook+zip',
      'Content-Disposition': `attachment; filename="${baseName}.cbz"`,
      'Content-Length': buffer.length
    });
    res.end(buffer);
  } catch (error) {
    console.error(`[downloadComicCbz] library=${libraryId} comic=${comicId} failed: ${error.message}`);
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Could not build CBZ: ${error.message}`);
  }
}

const server = http.createServer(async (req, res) => {
  if (!req.url) {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/login') {
    await handleLogin(req, res, url);
    return;
  }

  if (url.pathname === '/logout') {
    if (req.method !== 'GET') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }
    handleLogout(res);
    return;
  }

  // PWA-essential static assets must be reachable without auth so the login
  // page itself qualifies as an installable PWA (Edge/Chrome require manifest,
  // service worker, and icons to all load successfully on the page being
  // installed).
  const isPwaPublicAsset =
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/service-worker.js' ||
    url.pathname === '/icon.svg' ||
    url.pathname === '/apple-touch-icon.png' ||
    url.pathname === '/icon-192.png' ||
    url.pathname === '/icon-512.png' ||
    url.pathname === '/maskable-icon-192.png' ||
    url.pathname === '/maskable-icon-512.png' ||
    url.pathname.startsWith('/apple-splash/');

  if (isPwaPublicAsset && req.method === 'GET') {
    const served = await serveStaticAsset(res, url.pathname.slice(1));
    if (served) return;
  }

  if (!isAuthorized(req)) {
    sendLoginRedirect(req, res);
    return;
  }

  if (req.method !== 'GET') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  if (url.pathname === '/comic-reader.js') {
    const served = await serveStaticAsset(res, url.pathname.slice(1));
    if (served) return;
  }

  if (url.pathname === '/') {
    if (url.searchParams.has('zoom') || url.searchParams.has('page') || url.searchParams.has('spread')) {
      url.search = '';
      sendRedirect(res, url.pathname);
      return;
    }
    await renderHome(req, res);
    return;
  }

  const folderMatch = url.pathname.match(/^\/libraries\/([^/]+)\/folders\/([^/]+)$/);
  if (folderMatch) {
    if (url.searchParams.has('zoom') || url.searchParams.has('page') || url.searchParams.has('spread')) {
      url.search = '';
      sendRedirect(res, url.pathname);
      return;
    }
    await renderHome(req, res, folderMatch[1], folderMatch[2]);
    return;
  }

  const coverMatch = url.pathname.match(/^\/covers\/([^/]+)\/(.+)$/);
  if (coverMatch) {
    await proxyCover(req, res, coverMatch[1], coverMatch[2]);
    return;
  }

  const comicMatch = url.pathname.match(/^\/libraries\/([^/]+)\/comics\/([^/]+)$/);
  if (comicMatch) {
    await renderComicReader(req, res, comicMatch[1], comicMatch[2]);
    return;
  }

  const pageMatch = url.pathname.match(/^\/libraries\/([^/]+)\/comics\/([^/]+)\/pages\/(\d+)$/);
  if (pageMatch) {
    await proxyComicPage(req, res, pageMatch[1], pageMatch[2], pageMatch[3]);
    return;
  }

  const downloadMatch = url.pathname.match(/^\/libraries\/([^/]+)\/comics\/([^/]+)\/download$/);
  if (downloadMatch) {
    await downloadComicCbz(req, res, downloadMatch[1], downloadMatch[2]);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
});

server.listen(PORT, () => {
  debugLog(`YACReaderWeb listening on port ${PORT}`);
  debugLog(`Using YACReader server ${YACR_SERVER_URL}`);
  debugLog(`Basic auth ${BASIC_AUTH_ENABLED ? 'enabled' : 'disabled'}`);
});
