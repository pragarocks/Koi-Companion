const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage } = require('electron');
const path   = require('path');
const fs     = require('fs');
const cron   = require('node-cron');
const { getHanaThought, getHanaDream, checkOllamaStatus, getPCContext } = require('./hana-brain');

// ─── GPU / WebGL fix for transparent overlay window ───────────────────────────
// SwiftShader = software rasterizer: always supports WebGL, even on transparent
// Electron windows where hardware ANGLE/D3D fails due to compositor limits.
app.commandLine.appendSwitch('use-gl', 'swiftshader');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-webgl');

let Database, db;

const isDev    = process.argv.includes('--dev');
const DATA_DIR = path.join(app.getPath('userData'), 'koi-data');
const DB_PATH  = path.join(DATA_DIR, 'koi.db');

let mainWindow     = null;
let settingsWindow = null;
let tray           = null;

let lastThoughtTime  = 0;
let lastDreamChecked = 0;
let ollamaStatus     = { running: false, modelFound: false };
let pendingDream     = null;

// ─── Database ─────────────────────────────────────────────────────────────────
function initDatabase() {
  try { Database = require('better-sqlite3'); } catch { Database = null; }

  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

  if (Database) {
    db = new Database(DB_PATH);
    db.exec(`
      CREATE TABLE IF NOT EXISTS koi (
        id INTEGER PRIMARY KEY,
        name TEXT DEFAULT 'Hana',
        born_at INTEGER NOT NULL,
        last_fed INTEGER NOT NULL,
        last_water_change INTEGER NOT NULL,
        last_seen INTEGER NOT NULL,
        hunger REAL DEFAULT 100,
        health REAL DEFAULT 100,
        happiness REAL DEFAULT 100,
        water_quality REAL DEFAULT 100,
        age_days REAL DEFAULT 0,
        is_alive INTEGER DEFAULT 1,
        personality TEXT DEFAULT 'curious',
        memory TEXT DEFAULT '[]',
        total_feeds INTEGER DEFAULT 0,
        color_scheme TEXT DEFAULT 'classic'
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp INTEGER NOT NULL,
        type TEXT NOT NULL,
        data TEXT
      );
      CREATE TABLE IF NOT EXISTS dreams (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp INTEGER NOT NULL,
        dream TEXT,
        dream_mood TEXT,
        hours_away REAL
      );
    `);

    const koi = db.prepare('SELECT * FROM koi WHERE id=1').get();
    if (!koi) {
      const now = Date.now();
      db.prepare(`INSERT INTO koi (id,name,born_at,last_fed,last_water_change,last_seen)
                  VALUES (1,'Hana',?,?,?,?)`).run(now, now, now, now);
      logEvent('born', { name: 'Hana' });
      console.log('🐟 Hana created!');
    }
  } else {
    const jp = path.join(DATA_DIR, 'koi.json');
    if (!fs.existsSync(jp)) {
      const now = Date.now();
      fs.writeFileSync(jp, JSON.stringify({
        id:1, name:'Hana', born_at:now, last_fed:now, last_water_change:now, last_seen:now,
        hunger:100, health:100, happiness:100, water_quality:100,
        age_days:0, is_alive:1, personality:'curious', memory:[], total_feeds:0, color_scheme:'classic'
      }, null, 2));
    }
  }
}

function getKoi() {
  if (db) {
    const k = db.prepare('SELECT * FROM koi WHERE id=1').get();
    if (k && typeof k.memory === 'string') {
      try { k.memory = JSON.parse(k.memory); } catch { k.memory = []; }
    }
    return k;
  }
  const jp = path.join(DATA_DIR, 'koi.json');
  try { return JSON.parse(fs.readFileSync(jp, 'utf8')); } catch { return null; }
}

function saveKoi(data) {
  if (db) {
    const ms = typeof data.memory === 'string' ? data.memory : JSON.stringify(data.memory || []);
    db.prepare(`UPDATE koi SET name=?,last_fed=?,last_water_change=?,last_seen=?,
      hunger=?,health=?,happiness=?,water_quality=?,age_days=?,is_alive=?,
      personality=?,memory=?,total_feeds=?,color_scheme=? WHERE id=1`)
      .run(data.name, data.last_fed, data.last_water_change, data.last_seen,
           data.hunger, data.health, data.happiness, data.water_quality,
           data.age_days, data.is_alive, data.personality, ms,
           data.total_feeds, data.color_scheme);
  } else {
    fs.writeFileSync(path.join(DATA_DIR,'koi.json'), JSON.stringify(data, null, 2));
  }
}

function logEvent(type, data) {
  if (db) db.prepare('INSERT INTO events (timestamp,type,data) VALUES (?,?,?)')
             .run(Date.now(), type, JSON.stringify(data));
}

function pushMemory(koi, entry) {
  const mem = Array.isArray(koi.memory) ? koi.memory : [];
  mem.push({ ...entry, time: Date.now() });
  if (mem.length > 60) mem.shift();
  return mem;
}

// ─── Vitals Engine ────────────────────────────────────────────────────────────
function updateVitals() {
  const koi = getKoi();
  if (!koi || !koi.is_alive) return koi;

  const now    = Date.now();
  const hSeen  = (now - koi.last_seen)          / 3600000;
  const hFed   = (now - koi.last_fed)            / 3600000;
  const dWater = (now - koi.last_water_change)   / 86400000;

  const newHunger = Math.max(0, 100 - hFed * 3.5);
  const newWater  = Math.max(0, 100 - dWater * 18);

  let hDelta = 0;
  if (newHunger < 20) hDelta -= 0.5 * hSeen;
  if (newWater  < 30) hDelta -= 0.3 * hSeen;
  if (newHunger > 60 && newWater > 60) hDelta += 0.1 * hSeen;
  const newHealth = Math.max(0, Math.min(100, koi.health + hDelta));

  let hapDelta = 0;
  if (newHunger < 30) hapDelta -= 0.4  * hSeen;
  if (hSeen > 48)     hapDelta -= 0.2  * hSeen;
  if (newHunger > 70) hapDelta += 0.05 * hSeen;
  const newHappiness = Math.max(0, Math.min(100, koi.happiness + hapDelta));

  let personality = koi.personality || 'curious';
  if      (koi.age_days > 30 && koi.total_feeds > 20) personality = 'wise';
  else if (koi.age_days > 14 && newHappiness > 80)    personality = 'playful';
  else if (newHealth < 40)                             personality = 'frail';
  else if (newHunger < 20)                             personality = 'desperate';
  else if (koi.age_days > 7 && newHappiness > 70)     personality = 'sassy';

  const isDead  = newHealth <= 0;
  const updated = {
    ...koi,
    hunger: newHunger, health: newHealth, happiness: newHappiness,
    water_quality: newWater, age_days: (now - koi.born_at) / 86400000,
    last_seen: now, is_alive: isDead ? 0 : 1, personality
  };

  if (isDead && koi.is_alive) {
    logEvent('death', { reason: 'neglect', health: newHealth });
    pushToRenderer('fish-died', { vitals: updated });
    console.log('💀 Hana has died...');
  }

  saveKoi(updated);
  return updated;
}

// ─── AI Thought Loop ──────────────────────────────────────────────────────────
async function triggerHanaThought(trigger = null) {
  const now = Date.now();
  if (now - lastThoughtTime < 30000) return; // 30s debounce
  lastThoughtTime = now;

  const vitals = updateVitals();
  if (!vitals || !vitals.is_alive) return;

  try {
    const thought = await getHanaThought(vitals, trigger);
    const mem = pushMemory(vitals, { type: 'mood', mood: thought.mood });
    saveKoi({ ...vitals, memory: mem });
    pushToRenderer('hana-thought', { thought, vitals });
    console.log(`[AI] "${thought.thought}" (${thought._source})`);
  } catch (err) {
    console.error('[AI] Thought failed:', err.message);
  }
}

// ─── Dream System ─────────────────────────────────────────────────────────────
async function checkForDream() {
  const koi = getKoi();
  if (!koi || !koi.is_alive) return;

  const hoursAway = (Date.now() - koi.last_seen) / 3600000;
  if (hoursAway < 3 || Date.now() - lastDreamChecked < 60000) return;
  lastDreamChecked = Date.now();

  console.log(`[Dream] Away ${hoursAway.toFixed(1)}h — generating dream...`);

  try {
    const dream = await getHanaDream(koi, hoursAway);
    if (db) db.prepare('INSERT INTO dreams (timestamp,dream,dream_mood,hours_away) VALUES (?,?,?,?)')
               .run(Date.now(), dream.dream, dream.dream_mood, hoursAway);
    logEvent('dream', { dream: dream.dream, hours_away: hoursAway });
    pendingDream = dream;
    pushToRenderer('hana-dream', dream);
  } catch (err) {
    console.error('[Dream] Failed:', err.message);
  }
}

// ─── Seasonal Context ─────────────────────────────────────────────────────────
function getSeasonalContext() {
  const { season, hour, month } = getPCContext();
  const events = [];
  const now    = new Date();

  if (season === 'spring') events.push({ type: 'cherry_blossom', intensity: 0.6 });
  if (season === 'summer') events.push({ type: 'shimmer',        intensity: 0.4 });
  if (season === 'autumn') events.push({ type: 'maple_leaves',   intensity: 0.5 });
  if (season === 'winter') events.push({ type: 'frost',          intensity: 0.4 });

  const koi = getKoi();
  if (koi) {
    const born = new Date(koi.born_at);
    if (born.getMonth() === now.getMonth() && born.getDate() === now.getDate() && koi.age_days >= 1)
      events.push({ type: 'birthday', intensity: 1.0 });
  }

  if (hour >= 0  && hour < 3)   events.push({ type: 'midnight', intensity: 0.7 });
  if (hour >= 6  && hour < 8)   events.push({ type: 'sunrise',  intensity: 0.5 });
  if (hour >= 17 && hour < 19)  events.push({ type: 'sunset',   intensity: 0.5 });

  return { season, hour, events };
}

// ─── Renderer helper ──────────────────────────────────────────────────────────
function pushToRenderer(channel, data) {
  if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.webContents.send(channel, data);
}

// ─── Window Creation ──────────────────────────────────────────────────────────
function createFishWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;

  mainWindow = new BrowserWindow({
    width, height, x: 0, y: 0,
    transparent: true, frame: false,
    alwaysOnTop: true, skipTaskbar: true,
    resizable: false, hasShadow: false, focusable: false,
    webPreferences: {
      nodeIntegration: false, contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      webSecurity: false   // allow file:// XHR so Three.js can load koi.glb
    }
  });

  mainWindow.setIgnoreMouseEvents(true, { forward: true });
  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });

  // Bridge renderer console → terminal so we can see JS errors without DevTools
  mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
    const tag = ['[R:log]','[R:warn]','[R:error]','[R:debug]'][level] || '[R:?]';
    console.log(`${tag} ${message}  (${sourceId}:${line})`);
  });

  mainWindow.webContents.on('did-finish-load', async () => {
    console.log('[Main] Renderer ready');
    const vitals = updateVitals();
    pushToRenderer('vitals-update', vitals);
    pushToRenderer('seasonal-update', getSeasonalContext());
    pushToRenderer('ollama-status', ollamaStatus);

    await checkForDream();
    if (pendingDream) {
      setTimeout(() => { pushToRenderer('hana-dream', pendingDream); pendingDream = null; }, 3000);
    }

    setTimeout(() => triggerHanaThought('waking up, greeting the day'), 5000);
  });

  mainWindow.on('closed', () => { mainWindow = null; });

  cron.schedule('*/5 * * * *', () => {
    const v = updateVitals();
    pushToRenderer('vitals-update', v);
    pushToRenderer('seasonal-update', getSeasonalContext());
  });

  cron.schedule('*/4 * * * *', () => triggerHanaThought());
  cron.schedule('0 * * * *',   () => pushToRenderer('seasonal-update', getSeasonalContext()));
}

function createSettingsWindow() {
  if (settingsWindow) { settingsWindow.focus(); return; }

  settingsWindow = new BrowserWindow({
    width: 480, height: 700,
    frame: false, resizable: false, alwaysOnTop: true,
    webPreferences: {
      nodeIntegration: false, contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  settingsWindow.loadFile(path.join(__dirname, '../renderer/settings.html'));
  settingsWindow.on('closed', () => { settingsWindow = null; });
}

// ─── Tray ─────────────────────────────────────────────────────────────────────
function createTray() {
  const iconPath = path.join(__dirname, '../assets/tray-icon.png');
  const trayIcon = fs.existsSync(iconPath)
    ? nativeImage.createFromPath(iconPath)
    : nativeImage.createEmpty();

  tray = new Tray(trayIcon);
  tray.setToolTip('Koi Companion — Hana 🐟');

  const rebuildMenu = () => {
    const koi    = getKoi();
    const name   = koi ? koi.name : 'Hana';
    const status = !koi ? '?' : !koi.is_alive ? '💀 Passed'
                 : koi.health < 40 ? '⚠️ Unwell' : '✓ Healthy';
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: `🐟 ${name}  —  ${status}`, enabled: false },
      { type: 'separator' },
      { label: '🍚 Feed Now',               click: () => { feedKoi();    rebuildMenu(); } },
      { label: '💧 Change Water',           click: () => { changeWater(); rebuildMenu(); } },
      { label: '💭 Ask what she thinks',    click: () => triggerHanaThought('owner is curious what I think right now') },
      { label: '⚙️  Settings',              click: () => createSettingsWindow() },
      { type: 'separator' },
      { label: '👁️  Show / Hide Fish',      click: () => toggleFish() },
      { type: 'separator' },
      { label: '❌ Quit',                   click: () => app.quit() }
    ]));
  };

  rebuildMenu();
  tray.on('double-click', () => createSettingsWindow());
  setInterval(rebuildMenu, 60000);
}

// ─── Fish Actions ──────────────────────────────────────────────────────────────
function feedKoi() {
  const koi = getKoi();
  if (!koi || !koi.is_alive) return;

  const now = Date.now();
  const mem = pushMemory(koi, { type: 'fed' });
  const updated = {
    ...koi, last_fed: now, memory: mem,
    hunger:    Math.min(100, koi.hunger    + 35),
    happiness: Math.min(100, koi.happiness + 10),
    total_feeds: koi.total_feeds + 1
  };

  saveKoi(updated);
  logEvent('feed', { hunger_after: updated.hunger });
  pushToRenderer('fish-action', { type: 'feed', vitals: updated });
  setTimeout(() => triggerHanaThought('just got fed, reacting with delight'), 1500);
  console.log('🍚 Hana fed!');
}

function changeWater() {
  const koi = getKoi();
  if (!koi || !koi.is_alive) return;

  const now = Date.now();
  const mem = pushMemory(koi, { type: 'water_change' });
  const updated = {
    ...koi, last_water_change: now, water_quality: 100, memory: mem,
    health: Math.min(100, koi.health + 5)
  };

  saveKoi(updated);
  logEvent('water_change', {});
  pushToRenderer('fish-action', { type: 'water_change', vitals: updated });
  setTimeout(() => triggerHanaThought('fresh water just added, this is the best day'), 1500);
  console.log('💧 Water changed!');
}

function toggleFish() {
  if (!mainWindow)          { createFishWindow(); return; }
  if (mainWindow.isVisible()) mainWindow.hide();
  else                        mainWindow.show();
}

// ─── IPC ──────────────────────────────────────────────────────────────────────
ipcMain.handle('read-asset', (event, filename) => {
  const assetPath = path.join(__dirname, '../assets', filename);
  try {
    return fs.readFileSync(assetPath);   // returns a Buffer
  } catch (e) {
    console.error('[Main] read-asset failed:', e.message);
    return null;
  }
});

ipcMain.handle('get-vitals',         () => updateVitals());
ipcMain.handle('feed-koi',           () => { feedKoi();     return getKoi(); });
ipcMain.handle('change-water',       () => { changeWater(); return getKoi(); });
ipcMain.handle('get-seasonal',       () => getSeasonalContext());
ipcMain.handle('get-dreams',         () => db ? db.prepare('SELECT * FROM dreams ORDER BY timestamp DESC LIMIT 10').all() : []);
ipcMain.handle('get-events',         () => db ? db.prepare('SELECT * FROM events ORDER BY timestamp DESC LIMIT 20').all() : []);
ipcMain.handle('close-settings',     () => { if (settingsWindow) settingsWindow.close(); });
ipcMain.handle('open-settings',      () => createSettingsWindow());

ipcMain.handle('get-ollama-status',  async () => {
  ollamaStatus = await checkOllamaStatus();
  pushToRenderer('ollama-status', ollamaStatus);
  return ollamaStatus;
});

ipcMain.handle('ask-hana', async (event, prompt) => {
  const vitals = updateVitals();
  return getHanaThought(vitals, `owner asked: ${prompt}`);
});

ipcMain.handle('rename-koi', (event, name) => {
  const koi = getKoi();
  if (koi) saveKoi({ ...koi, name });
  return getKoi();
});

ipcMain.handle('set-mouse-events', (event, ignore) => {
  if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.setIgnoreMouseEvents(ignore, { forward: true });
});

ipcMain.handle('revive-koi', () => {
  const koi = getKoi();
  if (koi && !koi.is_alive) {
    const now = Date.now();
    const revived = {
      ...koi, is_alive: 1, health: 30, hunger: 50, happiness: 40,
      water_quality: 80, last_fed: now, last_water_change: now,
      last_seen: now, born_at: now, memory: []
    };
    saveKoi(revived);
    logEvent('reborn', { name: revived.name });
    pushToRenderer('vitals-update', revived);
    setTimeout(() => triggerHanaThought('just reborn into a new life, feeling disoriented but excited'), 3000);
    return revived;
  }
  return koi;
});

// ─── App Lifecycle ─────────────────────────────────────────────────────────────
app.whenReady().then(async () => {
  initDatabase();

  checkOllamaStatus().then(s => {
    ollamaStatus = s;
    if (!s.running)    console.warn('[Ollama] ⚠️  Not running — install from ollama.ai');
    if (!s.modelFound) console.warn('[Ollama] ⚠️  Model not found — run: ollama run qwen3:9b-q8');
    else               console.log('[Ollama] ✅ Ready');
  });

  createFishWindow();
  createTray();

  app.setLoginItemSettings({ openAtLogin: true, name: 'Koi Companion', path: process.execPath });
  console.log('🐟 Koi Companion started — Hana is awake!');
});

app.on('window-all-closed', e => e.preventDefault());
app.on('before-quit', () => {
  const koi = getKoi();
  if (koi) saveKoi({ ...koi, last_seen: Date.now() });
});
