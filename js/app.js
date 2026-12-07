// App-Start, Router und Tab-Leiste.
//
// Routen (Hash):  #/<tab>/<teil1>/<teil2>?a=b
//   tab ∈ training | plans | nutrition | stats | profile | welcome
//
// Jedes View-Modul exportiert:
//   render(root, ctx)  → optional Aufräumfunktion (wird bei Routenwechsel aufgerufen)
//   init(app)          → optional, einmalig beim Start (globale Dinge, z. B. Banner)
// ctx = { parts: string[], query: URLSearchParams, route: string, setTabbarHidden(bool), refresh() }

import { store } from './store.js';
import { h, icon, mount, toast, navigate } from './ui.js';

const TABS = [
  { key: 'training', label: 'Training', icon: 'dumbbell', module: './views/training.js' },
  { key: 'plans', label: 'Pläne', icon: 'list', module: './views/plans.js' },
  { key: 'nutrition', label: 'Ernährung', icon: 'apple', module: './views/nutrition.js' },
  { key: 'stats', label: 'Statistik', icon: 'chart', module: './views/stats.js' },
  { key: 'profile', label: 'Profil', icon: 'user', module: './views/profile.js' },
];
const EXTRA_ROUTES = {
  welcome: { module: './views/profile.js', tab: null, partsPrefix: ['welcome'], hideTabbar: true },
};

const viewEl = document.getElementById('view');
const tabbarEl = document.getElementById('tabbar');
const bannerEl = document.getElementById('global-banner');

let cleanup = null;
let currentRoute = null;
let renderToken = 0;
const moduleCache = new Map();

function loadModule(path) {
  if (!moduleCache.has(path)) moduleCache.set(path, import(path));
  return moduleCache.get(path);
}

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [pathPart, queryPart = ''] = raw.split('?');
  const segs = pathPart.split('/').filter(Boolean).map(decodeURIComponent);
  return { tab: segs[0] || 'training', parts: segs.slice(1), query: new URLSearchParams(queryPart), route: raw };
}

function renderTabbar(activeKey) {
  mount(tabbarEl, TABS.map((t) =>
    h('a.tab' + (t.key === activeKey ? '.active' : ''), {
      href: '#/' + t.key,
      'aria-current': t.key === activeKey ? 'page' : null,
      onclick: (e) => {
        // Erneutes Tippen auf aktiven Tab → zurück zur Startseite des Tabs
        if (t.key === activeKey && location.hash !== '#/' + t.key) { e.preventDefault(); navigate('#/' + t.key); }
        else if (t.key === activeKey) { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
      },
    }, icon(t.icon, { size: 25, stroke: t.key === activeKey ? 2.3 : 1.9 }), h('span.tab-label', t.label))));
}

function setTabbarHidden(hidden) {
  document.body.classList.toggle('no-tabbar', !!hidden);
}

async function route() {
  const { tab, parts, query, route: r } = parseHash();
  const extra = EXTRA_ROUTES[tab];
  const tabDef = TABS.find((t) => t.key === tab);
  if (!tabDef && !extra) { navigate('#/training', { replace: true }); return; }

  // Erststart → Willkommen
  if (!extra && !store.getMeta('onboarded')) { navigate('#/welcome', { replace: true }); return; }

  const token = ++renderToken;
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }

  const modulePath = extra ? extra.module : tabDef.module;
  const ctxParts = extra ? [...extra.partsPrefix, ...parts] : parts;
  renderTabbar(extra ? extra.tab : tab);
  setTabbarHidden(extra ? extra.hideTabbar : false);

  const sameTab = currentRoute && currentRoute.split('/')[0].split('?')[0] === r.split('/')[0].split('?')[0];
  currentRoute = r;

  let mod;
  try {
    mod = await loadModule(modulePath);
  } catch (err) {
    console.error(err);
    mount(viewEl, h('div.page', h('div.error-box', 'Dieser Bereich konnte nicht geladen werden. Bitte App neu starten.')));
    return;
  }
  if (token !== renderToken) return; // inzwischen weiter navigiert

  const root = h('div.page' + (sameTab ? '' : '.page-enter'));
  mount(viewEl, root);
  if (!sameTab || !history.state?.keepScroll) window.scrollTo(0, 0);

  const ctx = {
    parts: ctxParts,
    query,
    route: r,
    setTabbarHidden,
    refresh: () => route(),
  };
  try {
    const result = mod.render(root, ctx);
    cleanup = typeof result === 'function' ? result : null;
  } catch (err) {
    console.error(err);
    mount(root, h('div.error-box', 'Hier ist ein Fehler aufgetreten: ' + (err && err.message ? err.message : err)));
  }
}

function applyTheme() {
  const theme = store.settings().theme;
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}

async function boot() {
  store.onError((err) => {
    console.error('[store]', err);
    toast('Speichern fehlgeschlagen: ' + (err?.message || err), { type: 'error' });
  });
  await store.init();
  if (!store.persistent) {
    toast('Achtung: Daten können nicht dauerhaft gespeichert werden (privater Modus?).', { type: 'error', duration: 6000 });
  }
  applyTheme();
  store.on('meta:settings', applyTheme);

  // Globale Initialisierung der Module (z. B. Banner für laufendes Training).
  const app = { banner: bannerEl, store, navigate };
  await Promise.all(TABS.map(async (t) => {
    try {
      const mod = await loadModule(t.module);
      if (typeof mod.init === 'function') mod.init(app);
    } catch (err) { console.error('init', t.key, err); }
  }));

  window.addEventListener('hashchange', route);
  if (!location.hash) history.replaceState(null, '', '#/training');
  await route();
  document.body.classList.add('ready');
}

// Service Worker (Offline-Betrieb)
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw && nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            toast('Neue Version verfügbar', {
              global: true,
              action: { label: 'Neu laden', onclick: () => { store.flush().finally(() => location.reload()); } },
            });
          }
        });
      });
      // Als Home-Bildschirm-App bleibt KraftLog oft tagelang im Speicher, ohne neu zu laden – dann sucht iOS nie
      // nach Updates. Beim Zurückkehren in die App daher (höchstens stündlich) selbst nachsehen.
      let lastCheck = Date.now();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || !navigator.onLine || Date.now() - lastCheck < 3600_000) return;
        lastCheck = Date.now();
        reg.update().catch(() => { /* offline o. Ä. – beim nächsten Mal */ });
      });
    }).catch((err) => console.warn('SW-Registrierung fehlgeschlagen', err));
  });
}

window.addEventListener('unhandledrejection', (e) => console.error('Unbehandelt:', e.reason));

boot();
