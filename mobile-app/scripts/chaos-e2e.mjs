#!/usr/bin/env node
/**
 * Real-user mobile chaos E2E harness (zero extra npm dependencies).
 *
 * Serves `mobile-app/dist` over a local 127.0.0.1 HTTP server, launches headless
 * msedge.exe / chrome.exe at 390x844 via raw Chrome DevTools Protocol (CDP),
 * intercepts API calls via `Fetch.enable` (zero test backdoors in app code),
 * executes all 22 real-user chaos scenarios (12 core + 5 beta.9 UX/sync + 5 beta.10 parity),
 * captures 17 key screenshots, and exits non-zero on any assertion failure,
 * console error, page error, or horizontal overflow (`scrollWidth > clientWidth`).
 *
 * CLI flags:
 *   --out-dir <dir>   Directory for PNG screenshots (default: mobile-app/.chaos-artifacts)
 *   --dist-dir <dir>  Built Expo web dist dir (default: mobile-app/dist)
 *   --browser <path>  Optional explicit msedge.exe / chrome.exe binary path
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MOBILE_APP_ROOT = path.resolve(__dirname, '..');

const VIEWPORT = { width: 390, height: 844, deviceScaleFactor: 2 };
const STORAGE_PREFIX = 'botc-folio-mobile:v1:';
const SECRET_PREFIX = 'botc-folio-mobile-secret:v1:';
const SESSION_TOKEN_KEY = `${SECRET_PREFIX}auth.sessionToken.v1`;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function parseCliArgs(argv) {
  const opts = {
    outDir: path.join(MOBILE_APP_ROOT, '.chaos-artifacts'),
    distDir: path.join(MOBILE_APP_ROOT, 'dist'),
    browser: process.env.CHROME_PATH || process.env.EDGE_PATH || null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out-dir' && argv[i + 1]) {
      opts.outDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--out-dir=')) {
      opts.outDir = path.resolve(arg.slice('--out-dir='.length));
    } else if (arg === '--dist-dir' && argv[i + 1]) {
      opts.distDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--dist-dir=')) {
      opts.distDir = path.resolve(arg.slice('--dist-dir='.length));
    } else if (arg === '--browser' && argv[i + 1]) {
      opts.browser = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--browser=')) {
      opts.browser = arg.slice('--browser='.length);
    }
  }
  return opts;
}

function findBrowserExecutable(explicitPath) {
  const candidates = [
    explicitPath,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    'No headless Edge/Chrome binary found. Pass --browser <path> or set CHROME_PATH.',
  );
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

/* -------------------------------------------------------------------------- */
/* Procedural Constructivist PNG Fixtures (zero external network fetches)     */
/* -------------------------------------------------------------------------- */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function createConstructivistPng(width, height, variant = 'avatar') {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowOff = y * (width * 4 + 1);
    raw[rowOff] = 0; // filter: None
    for (let x = 0; x < width; x += 1) {
      const px = rowOff + 1 + x * 4;
      // Constructivist marble (#F6F6F3), ink (#0B0C10), Klein (#1434EA), crimson (#C81D2B)
      let r = 246;
      let g = 246;
      let b = 243;
      const border = x < 3 || y < 3 || x >= width - 3 || y >= height - 3;
      if (border) {
        r = 11; g = 12; b = 16;
      } else if (variant === 'avatar') {
        const dx = x - width / 2;
        const dy = y - height / 2;
        const dist = Math.hypot(dx, dy);
        if (dist < width * 0.28) {
          r = 20; g = 52; b = 234; // Klein blue core disc
        } else if (Math.abs(dx) < 2 || Math.abs(dy) < 2) {
          r = 11; g = 12; b = 16; // Crosshair
        } else if (x > width * 0.65 && y < height * 0.35) {
          r = 200; g = 29; b = 43; // Crimson corner block
        }
      } else {
        // Grimoire note image fixture: bold architectural blocks + crimson seal
        if (y < height * 0.24) {
          r = 11; g = 12; b = 16;
        } else if (x > width * 0.12 && x < width * 0.52 && y > height * 0.34 && y < height * 0.82) {
          r = 20; g = 52; b = 234;
        } else if (Math.hypot(x - width * 0.74, y - height * 0.58) < height * 0.18) {
          r = 200; g = 29; b = 43;
        }
      }
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const CHAOS_AVATAR_PNG = createConstructivistPng(64, 64, 'avatar');
const CHAOS_EVENT_NOTE_PNG = createConstructivistPng(240, 160, 'note');
const CHAOS_EVENT_NOTE_BASE64 = CHAOS_EVENT_NOTE_PNG.toString('base64');

function startStaticServer(distDir) {
  const indexHtmlPath = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    throw new Error(
      `Missing ${indexHtmlPath}. Run "npm run export:web" in mobile-app first.`,
    );
  }

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = decodeURIComponent(urlObj.pathname);

      // Lightweight blank origin document used between scenarios to seed localStorage
      // before cold-starting the app bundle (zero app-code backdoors).
      if (pathname === '/__chaos_seed') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><head><meta charset="utf-8"></head><body>seed</body></html>');
        return;
      }

      if (pathname === '/__chaos_img/avatar.png') {
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(CHAOS_AVATAR_PNG);
        return;
      }

      if (pathname === '/__chaos_img/event-note.png') {
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(CHAOS_EVENT_NOTE_PNG);
        return;
      }

      const safeRel = pathname.replace(/^\/+/, '');
      let filePath = path.resolve(distDir, safeRel);
      if (!filePath.startsWith(path.resolve(distDir))) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = indexHtmlPath;
      }

      const ext = path.extname(filePath).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime });
      fs.createReadStream(filePath).pipe(res);
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind static server port'));
        return;
      }
      resolve({ server, port: addr.port, origin: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function httpGetJson(urlStr) {
  return new Promise((resolve, reject) => {
    const req = http.get(urlStr, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(5000, () => {
      req.destroy(new Error(`Timeout fetching ${urlStr}`));
    });
  });
}

async function launchBrowser(browserPath) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'botc-chaos-cdp-'));
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--disable-background-networking',
    '--disable-extensions',
    '--disable-sync',
    '--mute-audio',
    '--disable-features=TranslateUI',
    'about:blank',
  ];

  const proc = spawn(browserPath, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let stderrBuf = '';
  const debugPort = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for browser DevTools port. stderr:\n${stderrBuf}`));
    }, 15_000);

    const onExit = (code) => {
      clearTimeout(timer);
      reject(new Error(`Browser exited prematurely (code=${code}). stderr:\n${stderrBuf}`));
    };
    proc.once('exit', onExit);

    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
      const match = stderrBuf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (match) {
        clearTimeout(timer);
        proc.off('exit', onExit);
        resolve(Number(match[1]));
      }
    });
  });

  // Discover the initial page target via local HTTP endpoint (no proxy).
  let pageWsUrl = null;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    try {
      const targets = await httpGetJson(`http://127.0.0.1:${debugPort}/json/list`);
      const pageTarget = Array.isArray(targets)
        ? targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
        : null;
      if (pageTarget) {
        pageWsUrl = pageTarget.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // retry
    }
    await delay(100);
  }
  if (!pageWsUrl) {
    throw new Error('Could not discover CDP page target WebSocket URL.');
  }

  return { proc, userDataDir, debugPort, pageWsUrl };
}

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolve(), { once: true });
      ws.addEventListener(
        'error',
        (evt) => reject(new Error(`CDP WebSocket error: ${evt.message || 'connect failed'}`)),
        { once: true },
      );
      ws.addEventListener('close', () => {
        this.closed = true;
        for (const entry of this.pending.values()) {
          entry.reject(new Error('CDP WebSocket closed'));
        }
        this.pending.clear();
      });
      ws.addEventListener('message', (evt) => {
        const msg = JSON.parse(String(evt.data));
        if (msg.id) {
          const entry = this.pending.get(msg.id);
          if (!entry) return;
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message}`));
          } else {
            entry.resolve(msg.result);
          }
          return;
        }
        if (msg.method) {
          const handlers = this.listeners.get(msg.method);
          if (handlers) {
            for (const fn of handlers) {
              try {
                fn(msg.params || {});
              } catch {
                // ignore listener error
              }
            }
          }
        }
      });
    });
  }

  send(method, params = {}) {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`CDP closed before sending ${method}`));
    }
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, handler) {
    if (!this.listeners.has(method)) {
      this.listeners.set(method, new Set());
    }
    this.listeners.get(method).add(handler);
    return () => {
      this.listeners.get(method)?.delete(handler);
    };
  }

  close() {
    this.closed = true;
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Fixture Factories (valid BOTC Match / Summary / User / Plaza / Stats)       */
/* -------------------------------------------------------------------------- */

const TB_ROLES = [
  { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official', firstNight: 33, otherNight: 0, ability: '首夜得知两名玩家中有一人是特定镇民。' },
  { id: 'librarian', name: '图书管理员', faction: 'townsfolk', source: 'official', firstNight: 34, otherNight: 0, ability: '首夜得知两名玩家中有一人是特定外来者。' },
  { id: 'investigator', name: '调查员', faction: 'townsfolk', source: 'official', firstNight: 35, otherNight: 0, ability: '首夜得知两名玩家中有一人是特定爪牙。' },
  { id: 'chef', name: '厨师', faction: 'townsfolk', source: 'official', firstNight: 36, otherNight: 0, ability: '首夜得知有多少对邪恶玩家相邻。' },
  { id: 'empath', name: '共情者', faction: 'townsfolk', source: 'official', firstNight: 37, otherNight: 53, ability: '每夜得知邻座存活玩家中有几名邪恶玩家。' },
  { id: 'fortuneteller', name: '占卜师', faction: 'townsfolk', source: 'official', firstNight: 38, otherNight: 54, ability: '每夜选择两名玩家，得知其中是否有恶魔。' },
  { id: 'undertaker', name: '掘墓人', faction: 'townsfolk', source: 'official', firstNight: 0, otherNight: 56, ability: '每夜得知昨天被处决玩家的角色。' },
  { id: 'monk', name: '僧侣', faction: 'townsfolk', source: 'official', firstNight: 0, otherNight: 13, ability: '除首夜外每夜保护一名其他玩家免受恶魔伤害。' },
  { id: 'ravenkeeper', name: '守鸦人', faction: 'townsfolk', source: 'official', firstNight: 0, otherNight: 42, ability: '若在夜间死亡，可查验一名玩家的角色。' },
  { id: 'virgin', name: '贞洁者', faction: 'townsfolk', source: 'official', firstNight: 0, otherNight: 0, ability: '首次被镇民提名时，该提名者立刻被处决。' },
  { id: 'slayer', name: '猎手', faction: 'townsfolk', source: 'official', firstNight: 0, otherNight: 0, ability: '每局一次在白天公开选择一名玩家，若其为恶魔则死亡。' },
  { id: 'soldier', name: '士兵', faction: 'townsfolk', source: 'official', firstNight: 0, otherNight: 0, ability: '你免疫恶魔的负面能力。' },
  { id: 'mayor', name: '镇长', faction: 'townsfolk', source: 'official', firstNight: 0, otherNight: 0, ability: '若仅剩三名玩家且白天无人处决，你的阵营获胜。' },
  { id: 'butler', name: '管家', faction: 'outsider', source: 'official', firstNight: 39, otherNight: 67, ability: '每夜选择一名主人，明天只有主人举手时你才能投票。' },
  { id: 'drunk', name: '酒鬼', faction: 'outsider', source: 'official', firstNight: 0, otherNight: 0, ability: '你不知道自己是酒鬼，你以为自己是一个镇民角色。' },
  { id: 'recluse', name: '陌客', faction: 'outsider', source: 'official', firstNight: 0, otherNight: 0, ability: '你可能被当作邪恶、爪牙或恶魔。' },
  { id: 'saint', name: '圣徒', faction: 'outsider', source: 'official', firstNight: 0, otherNight: 0, ability: '如果你死于处决，你的阵营落败。' },
  { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'official', firstNight: 17, otherNight: 8, ability: '每夜选择一名玩家使其在今晚与明天白天中毒。' },
  { id: 'spy', name: '间谍', faction: 'minion', source: 'official', firstNight: 48, otherNight: 68, ability: '每夜你可以查看魔典。' },
  { id: 'scarletwoman', name: '猩红女郎', faction: 'minion', source: 'official', firstNight: 0, otherNight: 20, ability: '若存活玩家不少于五人且恶魔死亡，你成为恶魔。' },
  { id: 'baron', name: '男爵', faction: 'minion', source: 'official', firstNight: 0, otherNight: 0, ability: '场上有额外两名外来者。' },
  { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official', firstNight: 0, otherNight: 24, ability: '除首夜外每夜选择一名玩家使其死亡。' },
];

function makeTbScriptSnapshot() {
  return {
    id: 'tb',
    name: '暗流涌动',
    origin: { kind: 'official', editionId: 'tb' },
    roles: TB_ROLES,
  };
}

function makeAuthUser(overrides = {}) {
  return {
    id: 'user-chaos-1',
    handle: 'chaos_keeper',
    displayName: '钟楼压测员',
    folioTitle: '压测手札',
    bio: '自动化实机链路验收',
    avatarKey: null,
    avatarUrl: null,
    email: null,
    emailVerified: false,
    profileVisibility: 'public',
    showStatsOnProfile: true,
    statsOptIn: true,
    status: 'active',
    groupId: 'default',
    groupName: '标准说书人',
    groupBadge: null,
    quotaMatches: 500,
    quotaScripts: 200,
    quotaMediaBytes: 52_428_800,
    quotaShares: 200,
    allowPublicProfile: true,
    allowLiveBridge: false,
    experimentalFeatures: [],
    usedMediaBytes: 0,
    recoveryCodesRemaining: 8,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
    ...overrides,
  };
}

function buildMatchAndSummary({
  id,
  title,
  playerCount = 5,
  winner = 'good',
  createdAt = '2026-12-28T10:00:00.000Z',
  updatedAt = '2026-12-28T11:00:00.000Z',
  eventCount = 1,
  singlePhaseEventCount = null,
}) {
  const script = makeTbScriptSnapshot();
  const rolePool = [
    'washerwoman',
    'fortuneteller',
    'chef',
    'empath',
    'undertaker',
    'monk',
    'ravenkeeper',
    'virgin',
    'slayer',
    'soldier',
    'mayor',
    'librarian',
    'investigator',
    'butler',
    'recluse',
    'poisoner',
    'scarletwoman',
    'imp',
  ];

  const players = Array.from({ length: playerCount }, (_, idx) => {
    const roleId =
      idx === playerCount - 1
        ? 'imp'
        : idx === playerCount - 2
          ? 'poisoner'
          : rolePool[idx % (rolePool.length - 2)];
    return {
      id: `seat-${idx + 1}`,
      seatIndex: idx,
      name: `玩家${idx + 1}`,
      roleId,
      dead: false,
      ghostVoteUsed: false,
      conditions: [],
      customStatuses: [],
    };
  });

  const phases = [
    { id: 'phase-n1', kind: 'night', index: 1, label: '第 1 夜' },
    { id: 'phase-d1', kind: 'day', index: 1, label: '第 1 天' },
  ];

  const events = [];
  const p1Count = singlePhaseEventCount ?? eventCount;
  for (let i = 0; i < eventCount; i += 1) {
    const inPhase1 = i < p1Count;
    const actor = players[i % players.length];
    const target = players[(i + 1) % players.length];
    events.push({
      id: `ev-${id}-${i + 1}`,
      phaseId: inPhase1 ? 'phase-n1' : 'phase-d1',
      typeId: 'custom',
      at: new Date(Date.parse(createdAt) + (i + 1) * 1000).toISOString(),
      actorPlayerIds: [actor.id],
      targetPlayerIds: [target.id],
      payload: {},
      text: `第 ${i + 1} 步：@#${actor.id} 观察了 @#${target.id} 的行动。`,
    });
  }

  const outcome = winner
    ? { winner, note: winner === 'good' ? '处决恶魔' : '恶魔存活到终局' }
    : undefined;

  const match = {
    schemaVersion: 1,
    id,
    title,
    createdAt,
    updatedAt,
    script,
    settings: {
      showPrepPhase: false,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players,
    phases,
    events,
    perspective: 'storyteller-omniscient',
    ...(outcome ? { outcome } : {}),
    meta: {},
  };

  const summary = {
    id,
    title,
    scriptId: script.id,
    scriptName: script.name,
    playerCount,
    eventCount: events.length,
    phaseCount: phases.length,
    currentPhaseLabel: phases[phases.length - 1].label,
    isFinished: Boolean(outcome),
    winner: outcome?.winner ?? null,
    latestLogPreview: events[events.length - 1]?.text ?? '',
    createdAt,
    updatedAt,
    awardEntries: [],
  };

  return { match, summary };
}

function build100StatsSeed() {
  const summaries = {};
  const matches = {};
  const baseMs = Date.parse('2026-12-29T12:00:00.000Z');
  for (let i = 0; i < 100; i += 1) {
    const ts = new Date(baseMs - i * 3600_000).toISOString();
    const winner = i < 58 ? 'good' : 'evil';
    const { match, summary } = buildMatchAndSummary({
      id: `chaos-stat-${String(i + 1).padStart(3, '0')}`,
      title: `暗流统计局 #${i + 1}`,
      playerCount: 5,
      winner,
      createdAt: ts,
      updatedAt: ts,
      eventCount: 1,
    });
    summaries[match.id] = summary;
    matches[match.id] = match;
  }
  return { summaries, matches };
}

function makeGlobalStatsResponse(labelPrefix = '全站') {
  return {
    cachedAt: '2026-12-29T12:00:00.000Z',
    cacheTtlSeconds: 60,
    overview: {
      eligibleMatches: 120,
      storytellerCount: 18,
      goodWins: 66,
      evilWins: 54,
      goodRate: 55.0,
      evilRate: 45.0,
      avgPlayers: 10.2,
      qualifiedScriptsCount: 2,
      playerBuckets: [
        { bucket: '7-9', matches: 40, goodWins: 22, evilWins: 18, goodRate: 55.0 },
        { bucket: '10-12', matches: 80, goodWins: 44, evilWins: 36, goodRate: 55.0 },
      ],
      monthlyTrend: [
        { month: '2026-12', matches: 120, goodWins: 66, evilWins: 54, goodRate: 55.0 },
      ],
    },
    scripts: [
      {
        scriptKey: `tb-${labelPrefix}`,
        nameZh: `${labelPrefix}暗流涌动`,
        nameEn: 'Trouble Brewing',
        isOfficial: true,
        matches: 80,
        storytellerCount: 12,
        goodWins: 44,
        evilWins: 36,
        goodRate: 55.0,
        avgPlayers: 9.8,
        lowDiversity: false,
      },
      {
        scriptKey: `bmr-${labelPrefix}`,
        nameZh: `${labelPrefix}黯月初升`,
        nameEn: 'Bad Moon Rising',
        isOfficial: true,
        matches: 40,
        storytellerCount: 8,
        goodWins: 22,
        evilWins: 18,
        goodRate: 55.0,
        avgPlayers: 11.0,
        lowDiversity: false,
      },
    ],
    roles: [
      {
        roleKey: 'fortuneteller',
        nameZh: '占卜师',
        nameEn: 'Fortune Teller',
        faction: 'townsfolk',
        isOfficial: true,
        appearances: 74,
        pickRate: 62.0,
        storytellerCount: 12,
        decidedGames: 74,
        wins: 42,
        winRate: 56.8,
        survivedCount: 30,
        survivalRate: 40.5,
        lowDiversity: false,
      },
    ],
    contributors: [
      {
        handle: 'chaos_keeper',
        displayName: `${labelPrefix}榜首说书人`,
        avatarUrl: null,
        groupBadge: null,
        eligibleMatches: 42,
        goodRate: 57.0,
      },
    ],
    availableScripts: [
      { scriptKey: `tb-${labelPrefix}`, nameZh: `${labelPrefix}暗流涌动`, nameEn: 'Trouble Brewing', isOfficial: true },
    ],
  };
}

function makePlazaMatches65() {
  const baseMs = Date.parse('2026-12-29T18:00:00.000Z');
  return Array.from({ length: 65 }, (_, idx) => {
    const ts = new Date(baseMs - idx * 3600_000).toISOString();
    const isTb = idx % 2 === 0;
    return {
      clientId: `plaza-match-${String(idx + 1).padStart(2, '0')}`,
      title: isTb ? `暗流广场复盘 #${idx + 1}` : `黯月广场复盘 #${idx + 1}`,
      scriptName: isTb ? '暗流涌动' : '黯月初升',
      scriptVersion: null,
      playerCount: 10,
      eventCount: 24,
      winner: idx % 3 === 0 ? 'evil' : 'good',
      createdAt: ts,
      updatedAt: ts,
      author: {
        handle: 'plaza_host',
        displayName: '广场说书人',
        avatarUrl: null,
        groupBadge: null,
      },
    };
  });
}

function makePlazaStorytellers(folioTitle = '广场说书人卷宗', handle = 'plaza_host') {
  return {
    items: [
      {
        handle,
        displayName: folioTitle,
        folioTitle,
        bio: '公开复盘合集',
        avatarUrl: null,
        groupBadge: null,
        isBookmarked: false,
        publicMatchCount: 65,
        matchingMatchCount: 65,
        goodWins: 43,
        evilWins: 22,
        otherCount: 0,
        latestUpdatedAt: '2026-12-29T18:00:00.000Z',
        topScripts: [{ scriptName: '暗流涌动', count: 33 }],
        previewMatches: [
          {
            clientId: 'plaza-match-01',
            title: `${folioTitle} · 首局`,
            scriptName: '暗流涌动',
            scriptVersion: null,
            playerCount: 10,
            eventCount: 24,
            winner: 'good',
            updatedAt: '2026-12-29T18:00:00.000Z',
          },
        ],
      },
    ],
    totalStorytellers: 1,
    totalMatchingMatches: 65,
    availableScripts: [
      { scriptName: '暗流涌动', count: 33 },
      { scriptName: '黯月初升', count: 32 },
    ],
  };
}

/* -------------------------------------------------------------------------- */
/* High-level CDP Page Driver                                                  */
/* -------------------------------------------------------------------------- */

class ChaosDriver {
  constructor(cdp, origin, outDir) {
    this.cdp = cdp;
    this.origin = origin;
    this.outDir = outDir;
    this.consoleErrors = [];
    this.pageErrors = [];
    this.routeHandler = null;
    this.activeFetchTimers = new Set();
    this.scenarioEpoch = 0;
  }

  async init() {
    await this.cdp.send('Page.enable');
    await this.cdp.send('Runtime.enable');
    await this.cdp.send('Emulation.setDeviceMetricsOverride', {
      width: VIEWPORT.width,
      height: VIEWPORT.height,
      deviceScaleFactor: VIEWPORT.deviceScaleFactor,
      mobile: true,
    });
    await this.cdp.send('Fetch.enable', {
      patterns: [
        { urlPattern: '*/api/*' },
        { urlPattern: '*chat/completions*' },
      ],
    });

    this.cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        const text = (params.args || [])
          .map((a) => a.value ?? a.description ?? '')
          .join(' ')
          .trim();
        this.consoleErrors.push(text || 'console.error');
      }
    });

    this.cdp.on('Runtime.exceptionThrown', (params) => {
      const details = params.exceptionDetails || {};
      const msg =
        details.exception?.description ||
        details.text ||
        'Uncaught page exception';
      this.pageErrors.push(msg);
    });

    this.cdp.on('Fetch.requestPaused', (params) => {
      void this.handleFetchPaused(params);
    });
  }

  clearErrors() {
    this.consoleErrors.length = 0;
    this.pageErrors.length = 0;
  }

  setRouteHandler(fn) {
    this.scenarioEpoch += 1;
    for (const timer of this.activeFetchTimers) {
      clearTimeout(timer);
    }
    this.activeFetchTimers.clear();
    this.routeHandler = fn;
  }

  async handleFetchPaused(params) {
    const { requestId, request } = params;
    const method = (request.method || 'GET').toUpperCase();
    const urlStr = request.url || '';
    const epoch = this.scenarioEpoch;

    const corsHeaders = [
      { name: 'Access-Control-Allow-Origin', value: '*' },
      { name: 'Access-Control-Allow-Headers', value: 'Content-Type, Authorization, X-Botc-Client' },
      { name: 'Access-Control-Allow-Methods', value: 'GET, POST, PUT, PATCH, DELETE, OPTIONS' },
    ];

    if (method === 'OPTIONS') {
      await this.safeFulfill(requestId, 204, '', corsHeaders);
      return;
    }

    let responseSpec = null;
    try {
      if (this.routeHandler) {
        responseSpec = await this.routeHandler({
          url: urlStr,
          method,
          headers: request.headers || {},
          postData: request.postData || null,
        });
      }
    } catch (err) {
      responseSpec = { status: 500, body: { error: String(err) } };
    }

    if (!responseSpec) {
      responseSpec = this.defaultApiResponse(urlStr, method);
    }

    if (responseSpec.delayMs && responseSpec.delayMs > 0) {
      await new Promise((resolve) => {
        const t = setTimeout(() => {
          this.activeFetchTimers.delete(t);
          resolve();
        }, responseSpec.delayMs);
        this.activeFetchTimers.add(t);
      });
    }

    if (epoch !== this.scenarioEpoch) {
      await this.safeFail(requestId, 'Aborted');
      return;
    }

    if (responseSpec.failReason) {
      await this.safeFail(requestId, responseSpec.failReason);
      return;
    }

    const status = responseSpec.status ?? 200;
    const bodyText =
      typeof responseSpec.body === 'string'
        ? responseSpec.body
        : JSON.stringify(responseSpec.body ?? {});
    const headers = [
      ...corsHeaders,
      { name: 'Content-Type', value: 'application/json; charset=utf-8' },
    ];
    await this.safeFulfill(requestId, status, bodyText, headers);
  }

  defaultApiResponse(urlStr) {
    if (urlStr.includes('/api/capabilities')) {
      return {
        status: 200,
        body: {
          available: true,
          auth: true,
          sync: true,
          social: true,
          liveBridge: false,
          media: false,
          registrationMode: 'open',
          cosBackupConfigured: false,
          cosMediaConfigured: false,
          maintenance: null,
          authenticated: false,
          user: null,
        },
      };
    }
    if (urlStr.includes('/api/announcements')) {
      return { status: 200, body: { available: true, announcements: [] } };
    }
    if (urlStr.includes('/api/social/public-teaser')) {
      return {
        status: 200,
        body: {
          totalStorytellers: 12,
          totalPublicMatches: 65,
          topScripts: [{ scriptName: '暗流涌动', count: 33 }],
          featuredFolios: [],
          generatedAt: '2026-12-29T12:00:00.000Z',
        },
      };
    }
    if (urlStr.includes('/api/stats/global/teaser')) {
      return {
        status: 200,
        body: {
          totalMatches: 120,
          decidedMatches: 120,
          storytellerCount: 18,
          scriptCount: 4,
          goodWins: 66,
          evilWins: 54,
          goodRate: 55.0,
          evilRate: 45.0,
          topScripts: [
            {
              scriptKey: 'tb',
              nameZh: '暗流涌动',
              nameEn: 'Trouble Brewing',
              isOfficial: true,
              matches: 80,
              goodRate: 55.0,
              evilRate: 45.0,
            },
          ],
          generatedAt: '2026-12-29T12:00:00.000Z',
        },
      };
    }
    if (urlStr.includes('/api/sync/bootstrap')) {
      return {
        status: 200,
        body: {
          incremental: false,
          hasCloudData: false,
          cursor: '2026-12-29T12:00:00.000Z',
          serverTime: '2026-12-29T12:00:00.000Z',
          trashCount: 0,
          usage: { usedMatches: 0, quotaMatches: 500, usedScripts: 0, quotaScripts: 200, trashMatches: 0, trashScripts: 0 },
          matches: [],
          scripts: [],
          preferences: null,
        },
      };
    }
    if (urlStr.includes('/api/sync/trash')) {
      return {
        status: 200,
        body: {
          items: [],
          usage: { usedMatches: 0, quotaMatches: 500, usedScripts: 0, quotaScripts: 200, trashMatches: 0, trashScripts: 0 },
        },
      };
    }
    if (urlStr.includes('/api/sync/preferences')) {
      return {
        status: 200,
        body: {
          ok: true,
          version: 1,
          serverUpdatedAt: '2026-12-30T08:00:00.000Z',
        },
      };
    }
    if (urlStr.includes('/api/social/my-matches')) {
      return { status: 200, body: { items: [] } };
    }
    if (urlStr.includes('/api/bookmarks')) {
      return { status: 200, body: { items: [] } };
    }
    if (urlStr.includes('/api/shares')) {
      return { status: 200, body: { items: [] } };
    }
    return { status: 200, body: { ok: true } };
  }

  async safeFulfill(requestId, responseCode, bodyText, responseHeaders) {
    try {
      await this.cdp.send('Fetch.fulfillRequest', {
        requestId,
        responseCode,
        responseHeaders,
        body: Buffer.from(bodyText, 'utf8').toString('base64'),
      });
    } catch {
      // Request may already be aborted on navigation or teardown.
    }
  }

  async safeFail(requestId, errorReason) {
    try {
      await this.cdp.send('Fetch.failRequest', { requestId, errorReason });
    } catch {
      // ignore
    }
  }

  async eval(expression) {
    const res = await this.cdp.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `Runtime.evaluate error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`,
      );
    }
    return res.result?.value;
  }

  async navigate(urlStr) {
    const loadPromise = new Promise((resolve) => {
      const off = this.cdp.on('Page.loadEventFired', () => {
        off();
        resolve();
      });
      setTimeout(() => {
        off();
        resolve();
      }, 15_000);
    });
    await this.cdp.send('Page.navigate', { url: urlStr });
    await loadPromise;
  }

  async resetOriginStorage(seedEntries = {}, sessionEntries = {}) {
    await this.navigate(`${this.origin}/__chaos_seed`);
    await this.eval(`(() => {
      localStorage.clear();
      sessionStorage.clear();
      const entries = ${JSON.stringify(seedEntries)};
      for (const [k, v] of Object.entries(entries)) {
        localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
      }
      const sess = ${JSON.stringify(sessionEntries)};
      for (const [k, v] of Object.entries(sess)) {
        sessionStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
      }
    })()`);
  }

  async dismissIntroIfPresent() {
    await delay(80);
    if (await this.hasTestId('horological-intro-curtain')) {
      await this.clickTestId('horological-intro-curtain', { useDomClick: true });
      await this.waitForTestIdGone('horological-intro-curtain', { timeoutMs: 3000 });
    }
  }

  async waitFor(predicateJs, { timeoutMs = 8000, pollMs = 30, label = 'condition' } = {}) {
    const start = Date.now();
    while (Date.now() - start <= timeoutMs) {
      const val = await this.eval(predicateJs);
      if (val) return val;
      await delay(pollMs);
    }
    const diag = await this.eval(`(() => {
      const ids = Array.from(document.querySelectorAll('[data-testid]')).slice(0, 25).map((el) => el.getAttribute('data-testid'));
      const text = (document.body?.innerText || '').slice(0, 240).replace(/\\s+/g, ' ');
      return { ids, text };
    })()`).catch(() => null);
    throw new Error(`Timed out after ${timeoutMs}ms waiting for: ${label} | diag=${JSON.stringify(diag)}`);
  }

  async waitForTestId(testId, opts = {}) {
    return this.waitFor(
      `Boolean(document.querySelector(${JSON.stringify(`[data-testid="${testId}"]`)}))`,
      { ...opts, label: `testID="${testId}"` },
    );
  }

  async waitForTestIdGone(testId, opts = {}) {
    return this.waitFor(
      `!document.querySelector(${JSON.stringify(`[data-testid="${testId}"]`)})`,
      { ...opts, label: `testID="${testId}" removed` },
    );
  }

  async waitForModalSettled(testId, settleMs = 360) {
    await this.waitForTestId(testId, { timeoutMs: 5000 });
    await this.waitFor(
      `(() => {
        const el = document.querySelector(${JSON.stringify(`[data-testid="${testId}"]`)});
        if (!el) return false;
        let node = el;
        while (node && node !== document.body) {
          const op = parseFloat(window.getComputedStyle(node).opacity);
          if (Number.isFinite(op) && op < 0.99) return false;
          node = node.parentElement;
        }
        return true;
      })()`,
      { timeoutMs: 3500, pollMs: 25, label: `modal "${testId}" full opacity` },
    );
    await delay(settleMs);
  }

  async hasTestId(testId) {
    return Boolean(
      await this.eval(
        `Boolean(document.querySelector(${JSON.stringify(`[data-testid="${testId}"]`)}))`,
      ),
    );
  }

  async getTextByTestId(testId) {
    return this.eval(
      `document.querySelector(${JSON.stringify(`[data-testid="${testId}"]`)})?.innerText ?? null`,
    );
  }

  async clickTestId(testId, { useDomClick = false } = {}) {
    if (useDomClick) {
      const clicked = await this.eval(`(() => {
        const el = document.querySelector(${JSON.stringify(`[data-testid="${testId}"]`)});
        if (!el) return false;
        el.scrollIntoView({ block: 'center', inline: 'center' });
        el.click();
        return true;
      })()`);
      assert(clicked, `Element not found for click: testID="${testId}"`);
      return;
    }

    // Wait until element is in viewport AND its bounding box has stabilized (e.g. RN Modal slide)
    let box = null;
    let prevY = null;
    let prevX = null;
    const deadline = Date.now() + 1000;
    while (Date.now() <= deadline) {
      box = await this.eval(`(() => {
        const el = document.querySelector(${JSON.stringify(`[data-testid="${testId}"]`)});
        if (!el) return null;
        el.scrollIntoView({ block: 'center', inline: 'center' });
        const rect = el.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const hit = document.elementFromPoint(cx, cy);
        return {
          x: cx,
          y: cy,
          w: rect.width,
          h: rect.height,
          hitInside: Boolean(hit && (el === hit || el.contains(hit))),
        };
      })()`);
      if (
        box &&
        box.w > 0 &&
        box.h > 0 &&
        box.y >= 1 &&
        box.y <= VIEWPORT.height - 1 &&
        prevY !== null &&
        Math.abs(box.y - prevY) < 1 &&
        Math.abs(box.x - prevX) < 1
      ) {
        break;
      }
      prevY = box ? box.y : null;
      prevX = box ? box.x : null;
      await delay(40);
    }
    assert(box !== null, `Element not found for click: testID="${testId}"`);
    if (box.w <= 0 || box.h <= 0 || box.y < 0 || box.y > VIEWPORT.height) {
      await this.eval(`document.querySelector(${JSON.stringify(`[data-testid="${testId}"]`)})?.click()`);
      return;
    }
    const x = Math.max(1, Math.min(VIEWPORT.width - 1, Math.round(box.x)));
    const y = Math.max(1, Math.min(VIEWPORT.height - 1, Math.round(box.y)));
    await this.cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x,
      y,
    });
    await this.cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
    await this.cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });
  }

  async dragTestIdByY(testId, deltaY, steps = 10) {
    const box = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(`[data-testid="${testId}"]`)});
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const rect = el.getBoundingClientRect();
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        w: rect.width,
        h: rect.height,
      };
    })()`);
    assert(box && box.w > 0 && box.h > 0, `Drag handle not visible: testID="${testId}"`);
    const startX = Math.max(1, Math.min(VIEWPORT.width - 1, Math.round(box.x)));
    const startY = Math.max(1, Math.min(VIEWPORT.height - 1, Math.round(box.y)));
    const endY = Math.max(4, Math.min(VIEWPORT.height - 4, Math.round(startY + deltaY)));

    await this.cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: startX,
      y: startY,
    });
    await this.cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: startX,
      y: startY,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
    await delay(20);
    for (let i = 1; i <= steps; i += 1) {
      const curY = Math.round(startY + ((endY - startY) * i) / steps);
      await this.cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: startX,
        y: curY,
        button: 'left',
        buttons: 1,
      });
      await delay(16);
    }
    await this.cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: startX,
      y: endY,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });
  }

  async fillTestId(testId, value) {
    const ok = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(`[data-testid="${testId}"]`)});
      if (!el) return false;
      el.scrollIntoView({ block: 'center' });
      el.focus();
      const proto = el.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) {
        setter.call(el, ${JSON.stringify(value)});
      } else {
        el.value = ${JSON.stringify(value)};
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    assert(ok, `Input element not found: testID="${testId}"`);
  }

  async assertHealthyViewport(label) {
    const check = await this.eval(`(() => {
      const doc = document.documentElement;
      const bodyText = document.body?.innerText || '';
      return {
        scrollWidth: doc.scrollWidth,
        clientWidth: doc.clientWidth,
        hasErrorBoundary: bodyText.includes('界面加载异常'),
        hasNaNText: /\bNaN\b/.test(bodyText),
      };
    })()`);

    assert(
      !check.hasErrorBoundary,
      `[${label}] AppErrorBoundary rendered!`,
    );
    assert(
      !check.hasNaNText,
      `[${label}] Rendered text contains "NaN"`,
    );
    assert(
      check.scrollWidth <= check.clientWidth,
      `[${label}] Horizontal overflow detected: scrollWidth=${check.scrollWidth} > clientWidth=${check.clientWidth}`,
    );
    assert(
      this.pageErrors.length === 0,
      `[${label}] Uncaught page errors: ${this.pageErrors.join(' | ')}`,
    );
    assert(
      this.consoleErrors.length === 0,
      `[${label}] Console errors: ${this.consoleErrors.join(' | ')}`,
    );
  }

  async saveScreenshot(filename) {
    fs.mkdirSync(this.outDir, { recursive: true });
    const { data } = await this.cdp.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    });
    const outPath = path.join(this.outDir, filename);
    fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
    return outPath;
  }

  appUrl(params = {}) {
    const sp = new URLSearchParams();
    sp.set('apiBase', this.origin);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) {
        sp.set(k, String(v));
      }
    }
    return `${this.origin}/?${sp.toString()}`;
  }
}

/* -------------------------------------------------------------------------- */
/* 12 Real-User Chaos E2E Scenarios                                           */
/* -------------------------------------------------------------------------- */

async function scenario01IntroCurtainAndReducedMotion(driver) {
  driver.setRouteHandler(null);
  await driver.resetOriginStorage({
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
    },
  });

  await driver.cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
  });

  await driver.navigate(driver.appUrl({ intro: '1' }));
  await driver.waitForTestId('horological-intro-curtain', { timeoutMs: 6000 });

  // Tap intro curtain to dismiss early
  await driver.clickTestId('horological-intro-curtain');
  await driver.waitForTestIdGone('horological-intro-curtain', { timeoutMs: 2500 });
  await driver.waitForTestId('gothic-bottom-bar', { timeoutMs: 4000 });
  await driver.assertHealthyViewport('S01-intro-dismiss');

  // Enable prefers-reduced-motion: reduce, clear sessionStorage, reload without ?intro=1
  await driver.cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await driver.resetOriginStorage({
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
    },
  });
  await driver.navigate(driver.appUrl());
  await driver.waitForTestId('gothic-bottom-bar', { timeoutMs: 6000 });
  const hasCurtainReduced = await driver.hasTestId('horological-intro-curtain');
  assert(!hasCurtainReduced, 'Intro curtain must skip immediately under prefers-reduced-motion: reduce');

  await driver.cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
  });
  await driver.assertHealthyViewport('S01-reduced-motion');
}

async function scenario02RapidBottomTabHammer(driver) {
  driver.setRouteHandler(null);
  await driver.resetOriginStorage({
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
    },
  });
  await driver.navigate(driver.appUrl({ screen: 'home' }));
  await driver.dismissIntroIfPresent();
  await driver.waitForTestId('gothic-bottom-bar', { timeoutMs: 6000 });

  const tabCycle = ['tab-plaza', 'tab-leaderboard', 'tab-profile', 'tab-folio'];
  for (let i = 0; i < 10; i += 1) {
    await driver.clickTestId(tabCycle[i % tabCycle.length], { useDomClick: true });
    await delay(22);
  }

  // Wait for final reveal to settle cleanly
  await delay(420);
  const opacityCheck = await driver.eval(`(() => {
    const target =
      document.querySelector('[data-testid="public-plaza-screen"]') ||
      document.querySelector('[data-testid="stats-leaderboard-screen"]') ||
      document.querySelector('[data-testid="home-sync-status-label"]') ||
      document.querySelector('[data-testid="profile-export-backup-btn"]');
    if (!target) return { ok: false, reason: 'no active screen element found' };
    let node = target;
    let minOpacity = 1;
    while (node && node !== document.body) {
      const op = parseFloat(window.getComputedStyle(node).opacity);
      if (Number.isFinite(op) && op < minOpacity) minOpacity = op;
      node = node.parentElement;
    }
    return { ok: minOpacity >= 0.99, minOpacity };
  })()`);
  assert(
    opacityCheck.ok,
    `Stuck HorologyReveal opacity after 10x tab hammer: ${JSON.stringify(opacityCheck)}`,
  );

  // Switch off-home to Plaza, then tap center '+' (tab-new) and verify activeTab === 'new'
  await driver.clickTestId('tab-plaza');
  await driver.waitForTestId('public-plaza-screen');
  await driver.clickTestId('tab-new');
  await driver.waitForTestId('new-match-modal');

  const plazaStillSelected = await driver.eval(
    `document.querySelector('[data-testid="tab-plaza"]')?.getAttribute('aria-selected')`,
  );
  assert(
    plazaStillSelected !== 'true',
    'Expected activeTab="new" to clear aria-selected on tab-plaza while NewMatchModal is open',
  );

  await driver.clickTestId('new-match-close');
  await driver.waitForTestIdGone('new-match-modal');
  await driver.assertHealthyViewport('S02-tab-hammer');
}

async function scenario03LocalStats100MidLoadInterruptAndAccuracy(driver) {
  driver.setRouteHandler(null);
  const { summaries, matches } = build100StatsSeed();
  const seed = {
    [`${STORAGE_PREFIX}matchSummaries`]: summaries,
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
    },
  };
  for (const [id, match] of Object.entries(matches)) {
    seed[`${STORAGE_PREFIX}match:${id}`] = match;
  }

  await driver.resetOriginStorage(seed);
  await driver.navigate(driver.appUrl({ screen: 'home' }));
  await driver.dismissIntroIfPresent();
  await driver.waitForTestId('home-featured-match', { timeoutMs: 8000 });

  // 4-way mid-load interruption latency checks (< 250ms each)
  const interrupts = [
    { name: 'home', targetTab: 'tab-folio', waitId: 'home-featured-match' },
    { name: 'plaza', targetTab: 'tab-plaza', waitId: 'public-plaza-screen' },
    { name: 'profile', targetTab: 'tab-profile', waitId: 'profile-export-backup-btn' },
    { name: 'global', targetTab: 'stats-tab-global', waitId: 'stats-login-required-card' },
  ];

  for (const item of interrupts) {
    await driver.clickTestId('tab-leaderboard', { useDomClick: true });
    await driver.waitForTestId('stats-tab-mine');
    await driver.clickTestId('stats-tab-mine', { useDomClick: true });
    await delay(12);
    const t0 = performance.now();
    await driver.clickTestId(item.targetTab, { useDomClick: true });
    await driver.waitForTestId(item.waitId, { timeoutMs: 2500, pollMs: 10 });
    const elapsedMs = performance.now() - t0;
    assert(
      elapsedMs < 250,
      `100-match local stats mid-load interrupt to "${item.name}" took ${elapsedMs.toFixed(1)}ms (>= 250ms)`,
    );
  }

  // Let full 100-match aggregation complete & assert 58.0% / 42.0% accuracy
  await driver.clickTestId('tab-leaderboard');
  await driver.waitForTestId('stats-tab-mine');
  await driver.clickTestId('stats-tab-mine');
  await driver.waitForTestId('stats-mine-content', { timeoutMs: 10_000 });

  const statsText = await driver.eval(
    `document.querySelector('[data-testid="stats-leaderboard-screen"]')?.innerText || ''`,
  );
  assert(statsText.includes('58.0%'), `Expected 58.0% good win rate in stats text`);
  assert(statsText.includes('42.0%'), `Expected 42.0% evil win rate in stats text`);
  assert(statsText.includes('100'), `Expected 100 total matches in stats text`);

  await driver.saveScreenshot('01-stats-mine-100.png');
  await driver.assertHealthyViewport('S03-stats-mine-100');

  // Warm cache hit (< 100ms) when toggling global -> mine
  await driver.clickTestId('stats-tab-global', { useDomClick: true });
  await driver.waitForTestId('stats-login-required-card', { timeoutMs: 2000, pollMs: 10 });
  const warmT0 = performance.now();
  await driver.clickTestId('stats-tab-mine', { useDomClick: true });
  await driver.waitForTestId('stats-mine-content', { timeoutMs: 1500, pollMs: 10 });
  const warmElapsedMs = performance.now() - warmT0;
  assert(
    warmElapsedMs < 100,
    `Warm local stats cache hit took ${warmElapsedMs.toFixed(1)}ms (>= 100ms)`,
  );
}

async function scenario04GlobalStats500Recovery(driver) {
  const user = makeAuthUser({ handle: 'stats_user', displayName: '大榜验证员' });
  driver.setRouteHandler(({ url }) => {
    if (url.includes('/api/capabilities')) {
      return {
        status: 200,
        body: {
          available: true,
          auth: true,
          sync: true,
          social: true,
          liveBridge: false,
          media: false,
          registrationMode: 'open',
          cosBackupConfigured: false,
          cosMediaConfigured: false,
          maintenance: null,
          authenticated: true,
          user,
        },
      };
    }
    if (url.includes('/api/stats/global')) {
      if (url.includes('timeRange=30d')) {
        return { status: 500, body: { error: '统计数据库临时繁忙 (500)' } };
      }
      return { status: 200, body: makeGlobalStatsResponse('全站') };
    }
    return null;
  });

  await driver.resetOriginStorage({
    [SESSION_TOKEN_KEY]: 'tok_stats_500',
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
      'authSync.cachedUser.v1': user,
    },
  });

  await driver.navigate(driver.appUrl({ screen: 'stats' }));
  await driver.waitForTestId('stats-list-scripts', { timeoutMs: 8000 });

  // Switch to 30d -> triggers HTTP 500
  await driver.clickTestId('stats-range-30d');
  await driver.waitForTestId('stats-global-error', { timeoutMs: 6000 });

  // Time-range pills MUST stay visible during error state!
  const hasRangeBar = await driver.hasTestId('stats-time-range-bar');
  const hasAllPill = await driver.hasTestId('stats-range-all');
  assert(
    hasRangeBar && hasAllPill,
    'Time-range pills disappeared on Global Stats HTTP 500 error',
  );

  await driver.saveScreenshot('02-stats-500-recovery.png');
  await driver.assertHealthyViewport('S04-stats-500');

  // Switch back to cached "all" -> recovers immediately
  await driver.clickTestId('stats-range-all');
  await driver.waitForTestId('stats-list-scripts', { timeoutMs: 4000 });
  const stillError = await driver.hasTestId('stats-global-error');
  assert(!stillError, 'Switching back to cached "all" did not clear global stats error');
  await driver.assertHealthyViewport('S04-stats-recovered');
}

async function scenario05PlazaSearchPaginationAndInterrupt(driver) {
  const user = makeAuthUser({ handle: 'plaza_tester', displayName: '广场压测员' });
  const allMatches65 = makePlazaMatches65();
  const { match: fullPlazaMatch } = buildMatchAndSummary({
    id: 'plaza-match-01',
    title: '暗流广场复盘 #1',
    playerCount: 8,
    winner: 'good',
    eventCount: 6,
  });

  driver.setRouteHandler(({ url }) => {
    if (url.includes('/api/capabilities')) {
      return {
        status: 200,
        body: {
          available: true,
          auth: true,
          sync: true,
          social: true,
          liveBridge: false,
          media: false,
          registrationMode: 'open',
          cosBackupConfigured: false,
          cosMediaConfigured: false,
          maintenance: null,
          authenticated: true,
          user,
        },
      };
    }
    if (url.includes('/api/social/public-storytellers')) {
      const parsed = new URL(url);
      const q = (parsed.searchParams.get('q') || '').trim();
      return {
        status: 200,
        delayMs: q ? 140 : 0,
        body: makePlazaStorytellers('广场说书人卷宗', 'plaza_host'),
      };
    }
    if (url.includes('/api/social/public-matches')) {
      const parsed = new URL(url);
      const q = (parsed.searchParams.get('q') || '').trim();
      const page = Math.max(1, Number(parsed.searchParams.get('page') || '1'));
      const pageSize = Math.max(1, Number(parsed.searchParams.get('pageSize') || '40'));
      const filtered = q
        ? allMatches65.filter((m) => m.title.includes(q) || m.scriptName.includes(q))
        : allMatches65;
      const start = (page - 1) * pageSize;
      const items = filtered.slice(start, start + pageSize);
      return {
        status: 200,
        delayMs: q ? 160 : 0,
        body: {
          items,
          total: filtered.length,
          page,
          pageSize,
          availableScripts: [
            { scriptName: '暗流涌动', count: 33 },
            { scriptName: '黯月初升', count: 32 },
          ],
        },
      };
    }
    if (url.includes('/api/profiles/')) {
      return {
        status: 200,
        delayMs: 650,
        body: {
          author: {
            handle: 'plaza_host',
            displayName: '广场说书人',
            avatarUrl: null,
            profileVisibility: 'public',
          },
          match: fullPlazaMatch,
        },
      };
    }
    return null;
  });

  await driver.resetOriginStorage({
    [SESSION_TOKEN_KEY]: 'tok_plaza_65',
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
      'authSync.cachedUser.v1': user,
    },
  });

  await driver.navigate(driver.appUrl({ screen: 'plaza' }));
  await driver.waitForTestId('plaza-mode-timeline', { timeoutMs: 8000 });
  await driver.clickTestId('plaza-mode-timeline');
  await driver.waitForTestId('plaza-timeline-list', { timeoutMs: 8000 });

  // Server pagination: initial page <= 40 items + load-more button expands beyond 40
  await driver.waitForTestId('plaza-load-more-btn', { timeoutMs: 6000 });
  const beforeCount = await driver.eval(
    `document.querySelectorAll('[data-testid^="plaza-timeline-entry-"]').length`,
  );
  assert(beforeCount >= 20 && beforeCount <= 40, `Unexpected initial plaza page count: ${beforeCount}`);

  await driver.clickTestId('plaza-load-more-btn');
  await driver.waitFor(
    `document.querySelectorAll('[data-testid^="plaza-timeline-entry-"]').length > ${beforeCount}`,
    { timeoutMs: 6000, label: 'plaza page 2 loaded' },
  );
  // Click once more if client-side visibleLimit steps by 20
  if (await driver.hasTestId('plaza-load-more-btn')) {
    await driver.clickTestId('plaza-load-more-btn');
    await delay(250);
  }
  const afterCount = await driver.eval(
    `document.querySelectorAll('[data-testid^="plaza-timeline-entry-"]').length`,
  );
  assert(afterCount > 40, `Expected >40 plaza entries after server pagination, got ${afterCount}`);

  await driver.saveScreenshot('03-plaza-paginated.png');
  await driver.assertHealthyViewport('S05-plaza-paginated');

  // Debounced search must NOT blank out the list into a full-screen loading spinner
  await driver.fillTestId('plaza-search-input', '暗流');
  let sawBlankSpinner = false;
  for (let i = 0; i < 16; i += 1) {
    if (await driver.hasTestId('plaza-live-loading')) {
      sawBlankSpinner = true;
      break;
    }
    await delay(30);
  }
  assert(!sawBlankSpinner, 'Plaza debounced search blanked list to full-screen spinner');
  await driver.waitFor(
    `document.querySelectorAll('[data-testid^="plaza-timeline-entry-"]').length > 0`,
    { timeoutMs: 4000, label: 'filtered plaza entries visible' },
  );

  // Interrupted match open: start slow match open, immediately switch to Home -> no route hijack!
  const firstEntryTestId = await driver.eval(
    `document.querySelector('[data-testid^="plaza-timeline-entry-"]')?.getAttribute('data-testid') || null`,
  );
  assert(firstEntryTestId, 'No plaza timeline entry found to open');
  await driver.clickTestId(firstEntryTestId, { useDomClick: true });
  await delay(50);
  await driver.clickTestId('tab-folio');
  await driver.waitForTestId('home-sync-status-label', { timeoutMs: 3000 });
  await delay(800);
  const hijackedToReplay = await driver.hasTestId('replay-grimoire-screen');
  assert(!hijackedToReplay, 'Interrupted plaza match open hijacked route back to replay');
  await driver.assertHealthyViewport('S05-plaza-interrupt');
}

async function scenario06LoginLogoutReloginIsolation(driver) {
  const userA = makeAuthUser({ id: 'u-a', handle: 'alpha_st', displayName: '说书人甲' });
  const userB = makeAuthUser({ id: 'u-b', handle: 'beta_st', displayName: '说书人乙' });

  driver.setRouteHandler(({ url, headers, postData }) => {
    const authHeader = headers.Authorization || headers.authorization || '';
    const isA = authHeader.includes('tok_user_a');
    const isB = authHeader.includes('tok_user_b');

    if (url.includes('/api/auth/login')) {
      const body = postData ? JSON.parse(postData) : {};
      if (body.identifier === 'alpha_st') {
        return { status: 200, body: { user: userA, sessionToken: 'tok_user_a' } };
      }
      if (body.identifier === 'beta_st') {
        return { status: 200, body: { user: userB, sessionToken: 'tok_user_b' } };
      }
      return { status: 401, body: { error: 'Invalid credentials' } };
    }
    if (url.includes('/api/auth/logout')) {
      return { status: 200, body: { authenticated: false } };
    }
    if (url.includes('/api/auth/me')) {
      return {
        status: 200,
        body: {
          authenticated: isA || isB,
          user: isA ? userA : isB ? userB : null,
        },
      };
    }
    if (url.includes('/api/capabilities')) {
      return {
        status: 200,
        body: {
          available: true,
          auth: true,
          sync: true,
          social: true,
          liveBridge: false,
          media: false,
          registrationMode: 'open',
          cosBackupConfigured: false,
          cosMediaConfigured: false,
          maintenance: null,
          authenticated: isA || isB,
          user: isA ? userA : isB ? userB : null,
        },
      };
    }
    if (url.includes('/api/social/public-storytellers')) {
      if (isA) return { status: 200, body: makePlazaStorytellers('甲专属卷宗', 'alpha_folio') };
      if (isB) return { status: 200, body: makePlazaStorytellers('乙专属卷宗', 'beta_folio') };
      return { status: 401, body: { error: 'Unauthorized' } };
    }
    if (url.includes('/api/social/public-matches')) {
      return { status: 200, body: { items: [], total: 0, page: 1, pageSize: 40, availableScripts: [] } };
    }
    if (url.includes('/api/stats/global')) {
      if (isA) return { status: 500, body: { error: '甲账号统计故障' } };
      if (isB) return { status: 200, body: makeGlobalStatsResponse('乙专属') };
      return { status: 401, body: { error: 'Unauthorized' } };
    }
    return null;
  });

  await driver.resetOriginStorage({
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
    },
  });

  await driver.navigate(driver.appUrl({ screen: 'profile' }));
  await driver.waitForTestId('auth-identifier-input', { timeoutMs: 8000 });

  // Login User A
  await driver.fillTestId('auth-identifier-input', 'alpha_st');
  await driver.fillTestId('auth-password-input', 'Password123');
  await driver.clickTestId('auth-submit-btn');
  await driver.waitForTestId('auth-logout-btn', { timeoutMs: 6000 });

  // Visit Plaza & Stats as User A (Stats errors with 500)
  await driver.clickTestId('tab-plaza');
  await driver.waitFor(
    `(document.body.innerText || '').includes('甲专属卷宗')`,
    { timeoutMs: 6000, label: 'User A plaza data' },
  );
  await driver.clickTestId('tab-leaderboard');
  await driver.waitForTestId('stats-global-error', { timeoutMs: 6000 });

  // Logout User A
  await driver.clickTestId('tab-profile');
  await driver.waitForTestId('auth-logout-btn');
  await driver.clickTestId('auth-logout-btn');
  await driver.waitForTestId('confirm-dialog-confirm-btn');
  await driver.clickTestId('confirm-dialog-confirm-btn');
  await driver.waitForTestId('auth-submit-btn', { timeoutMs: 6000 });

  // Re-login as User B
  await driver.fillTestId('auth-identifier-input', 'beta_st');
  await driver.fillTestId('auth-password-input', 'Password123');
  await driver.clickTestId('auth-submit-btn');
  await driver.waitForTestId('auth-logout-btn', { timeoutMs: 6000 });

  // Verify Plaza has User B data and ZERO stale User A data
  await driver.clickTestId('tab-plaza');
  await driver.waitFor(
    `(document.body.innerText || '').includes('乙专属卷宗')`,
    { timeoutMs: 6000, label: 'User B plaza data' },
  );
  const plazaTextB = await driver.eval(`document.body.innerText || ''`);
  assert(!plazaTextB.includes('甲专属卷宗'), 'Stale pre-logout User A plaza data leaked into User B');

  // Verify Stats has User B data and ZERO stale User A error
  await driver.clickTestId('tab-leaderboard');
  await driver.waitForTestId('stats-list-scripts', { timeoutMs: 6000 });
  const statsTextB = await driver.eval(`document.body.innerText || ''`);
  assert(statsTextB.includes('乙专属暗流涌动'), 'User B global stats did not render');
  assert(!statsTextB.includes('甲账号统计故障'), 'Stale pre-logout User A stats error leaked into User B');
  await driver.assertHealthyViewport('S06-cache-isolation');
}

async function scenario07OfflineAnd500ColdStartRetention(driver) {
  const cachedUser = makeAuthUser({
    id: 'user-offline-7',
    handle: 'offline_keeper',
    displayName: '离线守秘人',
  });

  // Part A: HTTP 500 cold-start
  driver.setRouteHandler(({ url }) => {
    if (url.includes('/api/capabilities') || url.includes('/api/auth/me') || url.includes('/api/sync/')) {
      return { status: 500, body: { error: 'Upstream 500' } };
    }
    return null;
  });

  await driver.resetOriginStorage({
    [SESSION_TOKEN_KEY]: 'tok_offline_cold_007',
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
      'authSync.cachedUser.v1': cachedUser,
    },
  });

  await driver.navigate(driver.appUrl({ screen: 'profile' }));
  await driver.waitForTestId('auth-logout-btn', { timeoutMs: 8000 });
  await delay(300);

  const badgeText500 = await driver.getTextByTestId('cloud-sync-status-badge');
  const bodyText500 = await driver.eval(`document.body.innerText || ''`);
  const tokenAfter500 = await driver.eval(`localStorage.getItem(${JSON.stringify(SESSION_TOKEN_KEY)})`);
  assert(bodyText500.includes('离线守秘人'), 'Cached displayName missing on HTTP 500 cold-start');
  assert(badgeText500 && badgeText500.includes('离线'), `Expected offline badge on HTTP 500 cold-start, got "${badgeText500}"`);
  assert(tokenAfter500 === 'tok_offline_cold_007', 'Session token was wiped on HTTP 500 cold-start');
  await driver.assertHealthyViewport('S07-500-cold-start');

  // Part B: Pure network disconnect cold-start
  driver.setRouteHandler(({ url }) => {
    if (url.includes('/api/')) {
      return { failReason: 'InternetDisconnected' };
    }
    return null;
  });

  await driver.navigate(driver.appUrl({ screen: 'profile' }));
  await driver.waitForTestId('auth-logout-btn', { timeoutMs: 8000 });
  await delay(300);
  const badgeTextOffline = await driver.getTextByTestId('cloud-sync-status-badge');
  const tokenAfterOffline = await driver.eval(`localStorage.getItem(${JSON.stringify(SESSION_TOKEN_KEY)})`);
  assert(badgeTextOffline && badgeTextOffline.includes('离线'), `Expected offline badge on network disconnect, got "${badgeTextOffline}"`);
  assert(tokenAfterOffline === 'tok_offline_cold_007', 'Session token was wiped on offline cold-start');
  await driver.assertHealthyViewport('S07-offline-cold-start');
}

async function scenario08ModalGuardrails(driver) {
  driver.setRouteHandler(({ url }) => {
    if (url.includes('chat/completions') || url.includes('/api/vision-proxy')) {
      return {
        status: 200,
        delayMs: 8000,
        body: { choices: [{ message: { content: 'OK' } }] },
      };
    }
    return null;
  });

  await driver.resetOriginStorage({
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
    },
  });

  await driver.navigate(driver.appUrl({ screen: 'home' }));
  await driver.dismissIntroIfPresent();
  await driver.waitForTestId('gothic-bottom-bar', { timeoutMs: 8000 });

  // 1) Empty 1-tap close
  await driver.clickTestId('tab-new');
  await driver.waitForTestId('new-match-modal');
  await driver.clickTestId('new-match-close');
  await driver.waitForTestIdGone('new-match-modal', { timeoutMs: 2500 });
  assert(!(await driver.hasTestId('modal-discard-confirm')), 'Clean modal showed discard prompt');

  // 2) Dirty inline discard confirm
  await driver.clickTestId('tab-new');
  await driver.waitForTestId('new-match-modal');
  await driver.fillTestId('new-match-title-input', '周六血月压测局');
  await driver.clickTestId('new-match-close');
  await driver.waitForTestId('modal-discard-confirm', { timeoutMs: 2500 });

  await driver.saveScreenshot('04-modal-discard.png');
  await driver.assertHealthyViewport('S08-modal-discard');

  // Keep editing preserves draft
  await driver.clickTestId('modal-discard-keep-btn');
  await driver.waitForTestIdGone('modal-discard-confirm', { timeoutMs: 2000 });
  const preservedTitle = await driver.eval(
    `document.querySelector('[data-testid="new-match-title-input"]')?.value`,
  );
  assert(preservedTitle === '周六血月压测局', `Draft lost after keep-editing: "${preservedTitle}"`);

  // Confirm discard closes modal cleanly
  await driver.clickTestId('new-match-close');
  await driver.waitForTestId('modal-discard-confirm');
  await driver.clickTestId('modal-discard-confirm-btn');
  await driver.waitForTestIdGone('new-match-modal', { timeoutMs: 2500 });

  // 3) Mid-submit busy lock + explicit cancel (via AiImportModal connection test)
  await driver.clickTestId('home-util-ai-import');
  await driver.waitForTestId('ai-import-close-btn', { timeoutMs: 4000 });
  if (!(await driver.hasTestId('ai-import-api-key-input'))) {
    await driver.clickTestId('ai-import-config-toggle');
    await driver.waitForTestId('ai-import-api-key-input', { timeoutMs: 3000 });
  }
  await driver.fillTestId('ai-import-api-key-input', 'sk-chaos-busy-test');
  await driver.clickTestId('ai-import-test-config-btn');
  await delay(120);

  // Tapping close while busy MUST NOT close the modal immediately
  await driver.clickTestId('ai-import-close-btn', { useDomClick: true });
  await delay(180);
  const stillOpenWhileBusy = await driver.hasTestId('ai-import-close-btn');
  assert(stillOpenWhileBusy, 'Busy modal closed accidentally without explicit cancel');

  // Explicit cancel button aborts in-flight work cleanly
  const hasBusyCancel = await driver.hasTestId('modal-busy-cancel-btn');
  assert(hasBusyCancel, 'Missing explicit busy cancel button (testID="modal-busy-cancel-btn")');
  await driver.clickTestId('modal-busy-cancel-btn');
  await delay(250);
  await driver.assertHealthyViewport('S08-modal-busy-cancel');
}

async function scenario09Editor18pRapidTogglesDedupAndUndo(driver) {
  driver.setRouteHandler(null);
  const { match, summary } = buildMatchAndSummary({
    id: 'chaos-18p-match',
    title: '18人极限魔典压测局',
    playerCount: 18,
    winner: null,
    eventCount: 4,
    singlePhaseEventCount: 2,
  });

  await driver.resetOriginStorage({
    [`${STORAGE_PREFIX}matchSummaries`]: { [match.id]: summary },
    [`${STORAGE_PREFIX}match:${match.id}`]: match,
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
      'mobile.activeMatchId.v1': match.id,
    },
  });

  await driver.navigate(driver.appUrl({ screen: 'home' }));
  await driver.dismissIntroIfPresent();
  await driver.waitForTestId('home-continue-match', { timeoutMs: 8000 });
  await driver.clickTestId('home-continue-match');
  await driver.waitForTestId('grimoire-round-table', { timeoutMs: 6000 });

  // Verify 18 seats rendered
  const seatCount = await driver.eval(
    `document.querySelectorAll('[data-testid^="seat-node-"]').length`,
  );
  assert(seatCount === 18, `Expected 18 seat nodes, got ${seatCount}`);

  // Rapidly toggle dead + poisoned + drunk on seat-1 without waiting between toggles
  await driver.clickTestId('seat-node-seat-1');
  await driver.waitForTestId('player-record-modal', { timeoutMs: 4000 });
  await driver.clickTestId('status-toggle-dead', { useDomClick: true });
  await driver.clickTestId('status-toggle-poisoned', { useDomClick: true });
  await driver.clickTestId('status-toggle-drunk', { useDomClick: true });
  await delay(250);

  const toggleStates = await driver.eval(`(() => {
    const raw = localStorage.getItem(${JSON.stringify(`${STORAGE_PREFIX}match:chaos-18p-match`)});
    const parsed = raw ? JSON.parse(raw) : null;
    const overrides = parsed?.meta?.playerStatusOverrides?.['seat-1'] || {};
    return {
      dead: Boolean(overrides?.dead?.active),
      poisoned: Boolean(overrides?.poisoned?.active),
      drunk: Boolean(overrides?.drunk?.active),
      rawOverrides: overrides,
    };
  })()`);
  assert(
    toggleStates.dead && toggleStates.poisoned && toggleStates.drunk,
    `Rapid status toggles clobbered each other: ${JSON.stringify(toggleStates)}`,
  );

  await driver.clickTestId('player-record-close');
  await driver.waitForTestIdGone('player-record-modal', { timeoutMs: 2500 });

  await driver.saveScreenshot('05-editor-18p.png');
  await driver.assertHealthyViewport('S09-editor-18p');

  // Double-tap submit dedup in QuickLogModal
  await driver.clickTestId('drawer-snap-expanded');
  await delay(150);
  const logCountBefore = await driver.eval(
    `document.querySelectorAll('[data-testid^="log-row-"]').length`,
  );
  await driver.clickTestId('thumb-add-note-btn');
  await driver.waitForTestId('quick-log-custom-input', { timeoutMs: 4000 });
  await driver.fillTestId('quick-log-custom-input', '双点防重压测记录');

  // Fire two clicks synchronously in the same frame to stress submit lock
  await driver.eval(`(() => {
    const btn = document.querySelector('[data-testid="quick-log-commit"]');
    if (btn) {
      btn.click();
      btn.click();
    }
  })()`);
  await driver.waitForTestIdGone('quick-log-modal', { timeoutMs: 3000 });
  await delay(180);

  const logCountAfterCommit = await driver.eval(
    `document.querySelectorAll('[data-testid^="log-row-"]').length`,
  );
  assert(
    logCountAfterCommit === logCountBefore + 1,
    `Double-tap submit created duplicates: before=${logCountBefore}, after=${logCountAfterCommit}`,
  );

  // Multi-undo: delete 2 log rows via log-edit-modal sequentially, then restore both rapidly
  const firstTwoIds = await driver.eval(`Array.from(document.querySelectorAll('[data-testid^="log-row-"]')).slice(0, 2).map((el) => el.getAttribute('data-testid').replace('log-row-', ''))`);
  assert(firstTwoIds.length === 2, `Need 2 log rows for multi-undo test, got ${firstTwoIds.length}`);

  for (const evId of firstTwoIds) {
    await driver.clickTestId(`log-row-${evId}`, { useDomClick: true });
    await driver.waitForTestId('log-edit-modal', { timeoutMs: 2500 });
    await driver.clickTestId('log-edit-delete-btn', { useDomClick: true });
    await driver.waitForTestIdGone('log-edit-modal', { timeoutMs: 2500 });
    await delay(80);
  }

  await driver.waitForTestId('undo-delete-btn', { timeoutMs: 2500 });
  const countAfterDeletes = await driver.eval(
    `document.querySelectorAll('[data-testid^="log-row-"]').length`,
  );
  assert(
    countAfterDeletes === logCountAfterCommit - 2,
    `Expected ${logCountAfterCommit - 2} logs after 2 deletes, got ${countAfterDeletes}`,
  );

  // Rapidly click undo twice
  await driver.clickTestId('undo-delete-btn', { useDomClick: true });
  await delay(25);
  await driver.clickTestId('undo-delete-btn', { useDomClick: true });
  await delay(200);

  const countAfterUndo = await driver.eval(
    `document.querySelectorAll('[data-testid^="log-row-"]').length`,
  );
  assert(
    countAfterUndo === logCountAfterCommit,
    `Multi-undo dropped restore: expected ${logCountAfterCommit}, got ${countAfterUndo}`,
  );
  await driver.assertHealthyViewport('S09-editor-undo');
}

async function scenario10Replay120eRapidSteppingAndWindowing(driver) {
  driver.setRouteHandler(null);
  const { match, summary } = buildMatchAndSummary({
    id: 'chaos-120e-match',
    title: '120事件回放压测局',
    playerCount: 10,
    winner: 'good',
    eventCount: 120,
    singlePhaseEventCount: 100,
  });

  await driver.resetOriginStorage({
    [`${STORAGE_PREFIX}matchSummaries`]: { [match.id]: summary },
    [`${STORAGE_PREFIX}match:${match.id}`]: match,
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
      'mobile.activeMatchId.v1': match.id,
    },
  });

  await driver.navigate(driver.appUrl({ screen: 'home' }));
  await driver.dismissIntroIfPresent();
  await driver.waitForTestId('home-open-replay', { timeoutMs: 8000 });
  await driver.clickTestId('home-open-replay');
  await driver.waitForTestId('replay-grimoire-screen', { timeoutMs: 6000 });

  // Rapidly fire 8 next-step clicks without waiting
  for (let i = 0; i < 8; i += 1) {
    await driver.clickTestId('replay-next-btn', { useDomClick: true });
    await delay(15);
  }
  await delay(200);
  const textAfter8 = await driver.eval(
    `document.querySelector('[data-testid="replay-grimoire-screen"]')?.innerText || ''`,
  );
  assert(
    textAfter8.includes('8/120'),
    `Rapid next-step dropped steps! Expected "8/120" in replay screen`,
  );

  // Rapidly fire 3 prev-step clicks -> must land at 5/120
  for (let i = 0; i < 3; i += 1) {
    await driver.clickTestId('replay-prev-btn', { useDomClick: true });
    await delay(15);
  }
  await delay(200);
  const textAfterPrev3 = await driver.eval(
    `document.querySelector('[data-testid="replay-grimoire-screen"]')?.innerText || ''`,
  );
  assert(
    textAfterPrev3.includes('5/120'),
    `Rapid prev-step dropped steps! Expected "5/120" in replay screen`,
  );

  // Check windowed log rendering: either replay-load-more-btn exists OR initial DOM row count is bounded (< 100)
  const windowInfo = await driver.eval(`({
    rowCount: document.querySelectorAll('[data-testid^="replay-log-step-"]').length,
    hasLoadMore: Boolean(document.querySelector('[data-testid="replay-load-more-btn"]')),
  })`);
  assert(
    windowInfo.hasLoadMore || (windowInfo.rowCount > 0 && windowInfo.rowCount < 100),
    `Expected windowed log rendering for 100-event phase, got ${JSON.stringify(windowInfo)}`,
  );

  await driver.saveScreenshot('06-replay-120e.png');
  await driver.assertHealthyViewport('S10-replay-120e');
}

async function scenario11Backup100MatchesNonFreeze(driver) {
  driver.setRouteHandler(null);
  const { summaries, matches } = build100StatsSeed();
  const seed = {
    [`${STORAGE_PREFIX}matchSummaries`]: summaries,
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
    },
  };
  for (const [id, match] of Object.entries(matches)) {
    seed[`${STORAGE_PREFIX}match:${id}`] = match;
  }

  await driver.resetOriginStorage(seed);
  await driver.navigate(driver.appUrl({ screen: 'profile' }));
  await driver.waitForTestId('profile-export-backup-btn', { timeoutMs: 8000 });

  // Install rAF frame monitor + suppress real browser file-save prompt while keeping Blob creation real
  await driver.eval(`(() => {
    window.__chaosBackupDownloaded = false;
    const origClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function(...args) {
      if (this.download && this.download.endsWith('.json')) {
        window.__chaosBackupDownloaded = true;
        return;
      }
      return origClick.apply(this, args);
    };
    window.__chaosRafTicks = 0;
    window.__chaosMaxGapMs = 0;
    window.__chaosLastRaf = performance.now();
    window.__chaosRafActive = true;
    const tick = (now) => {
      if (!window.__chaosRafActive) return;
      const gap = now - window.__chaosLastRaf;
      if (gap > window.__chaosMaxGapMs) window.__chaosMaxGapMs = gap;
      window.__chaosLastRaf = now;
      window.__chaosRafTicks += 1;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  })()`);

  await driver.clickTestId('profile-export-backup-btn');
  await driver.waitForTestId('profile-backup-feedback', { timeoutMs: 12_000 });

  const perfResult = await driver.eval(`(() => {
    window.__chaosRafActive = false;
    return {
      ticks: window.__chaosRafTicks,
      maxGapMs: window.__chaosMaxGapMs,
      downloaded: window.__chaosBackupDownloaded,
      feedback: document.querySelector('[data-testid="profile-backup-feedback"]')?.innerText || '',
    };
  })()`);

  assert(
    perfResult.downloaded || perfResult.feedback.includes('备份'),
    `100-match backup export did not succeed: ${JSON.stringify(perfResult)}`,
  );
  assert(
    perfResult.ticks >= 2,
    `UI loop appeared frozen during 100-match backup export (rAF ticks=${perfResult.ticks}, maxGap=${perfResult.maxGapMs.toFixed(1)}ms)`,
  );
  await driver.assertHealthyViewport('S11-backup-100');
}

async function scenario12DeepLinkShareInterruptedByTabSwitch(driver) {
  const { match: sharedMatch } = buildMatchAndSummary({
    id: 'shared-deep-match-12',
    title: '深链分享慢响应对局',
    playerCount: 8,
    winner: 'good',
    eventCount: 5,
  });

  driver.setRouteHandler(({ url }) => {
    if (url.includes('/api/s/chaos-slow-share')) {
      return {
        status: 200,
        delayMs: 700,
        body: {
          locked: false,
          share: {
            slug: 'chaos-slow-share',
            kind: 'match',
            title: sharedMatch.title,
            scriptName: sharedMatch.script.name,
            scriptVersion: null,
            hasPasscode: false,
            defaultBlind: false,
            allowImport: true,
            viewCount: 1,
            expiresAt: null,
            createdAt: '2026-12-29T10:00:00.000Z',
            author: {
              handle: 'share_author',
              displayName: '分享者',
              avatarUrl: null,
              profileVisibility: 'public',
            },
          },
          match: sharedMatch,
        },
      };
    }
    return null;
  });

  await driver.resetOriginStorage({
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
    },
  });

  await driver.navigate(driver.appUrl({ share: 'chaos-slow-share' }));
  await driver.waitForTestId('deeplink-status-banner', { timeoutMs: 6000 });

  // Immediately switch to Plaza while share fetch is still in-flight
  await driver.clickTestId('tab-plaza');
  await driver.waitForTestId('public-plaza-screen', { timeoutMs: 3000 });
  const bannerStillVisible = await driver.hasTestId('deeplink-status-banner');
  assert(!bannerStillVisible, 'Stale deeplink-status-banner remained visible after tab switch');

  // Wait past the 700ms delayed API resolution and assert ZERO route hijack
  await delay(900);
  const onPlazaStill = await driver.hasTestId('public-plaza-screen');
  const hijackedToReplay = await driver.hasTestId('replay-grimoire-screen');
  assert(
    onPlazaStill && !hijackedToReplay,
    `Deep-link response hijacked route after tab switch (onPlaza=${onPlazaStill}, replay=${hijackedToReplay})`,
  );
  await driver.assertHealthyViewport('S12-deeplink-interrupt');
}

/* -------------------------------------------------------------------------- */
/* Beta.9 Permanent Regression Scenarios (13 - 17)                            */
/* -------------------------------------------------------------------------- */

async function scenario13ProfileSyncStuckRecoveryAndSettings(driver) {
  const user = makeAuthUser({
    id: 'user-beta9-sync',
    handle: 'sync_keeper',
    displayName: '同步设置压测员',
  });
  let bootstrapCalls = 0;

  driver.setRouteHandler(({ url }) => {
    if (url.includes('/api/auth/me')) {
      return {
        status: 200,
        body: {
          authenticated: true,
          user,
        },
      };
    }
    if (url.includes('/api/capabilities')) {
      return {
        status: 200,
        body: {
          available: true,
          auth: true,
          sync: true,
          social: true,
          liveBridge: false,
          media: false,
          registrationMode: 'open',
          cosBackupConfigured: false,
          cosMediaConfigured: false,
          maintenance: null,
          authenticated: true,
          user,
        },
      };
    }
    if (url.includes('/api/sync/bootstrap')) {
      bootstrapCalls += 1;
      if (bootstrapCalls === 1) {
        // Simulate a stalled sync response that must be interrupted via cancel button
        return {
          status: 200,
          delayMs: 8000,
          body: {
            incremental: false,
            hasCloudData: false,
            cursor: '2026-12-30T05:00:00.000Z',
            serverTime: '2026-12-30T05:00:00.000Z',
            trashCount: 0,
            usage: { usedMatches: 0, quotaMatches: 500, usedScripts: 0, quotaScripts: 200, trashMatches: 0, trashScripts: 0 },
            matches: [],
            scripts: [],
            preferences: null,
          },
        };
      }
      return {
        status: 200,
        body: {
          incremental: false,
          hasCloudData: false,
          cursor: '2026-12-30T05:05:00.000Z',
          serverTime: '2026-12-30T05:05:00.000Z',
          trashCount: 0,
          usage: { usedMatches: 0, quotaMatches: 500, usedScripts: 0, quotaScripts: 200, trashMatches: 0, trashScripts: 0 },
          matches: [],
          scripts: [],
          preferences: null,
        },
      };
    }
    return null;
  });

  await driver.resetOriginStorage({
    [SESSION_TOKEN_KEY]: 'tok_beta9_sync_13',
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
      'authSync.cachedUser.v1': user,
    },
  });

  await driver.navigate(driver.appUrl({ screen: 'profile' }));
  await driver.waitForTestId('cloud-sync-now-btn', { timeoutMs: 8000 });
  await driver.waitForTestId('settings-section', { timeoutMs: 8000 });

  // First sync may already be running on cold start (autoSync) or started manually
  if (!(await driver.hasTestId('profile-sync-cancel-btn'))) {
    await driver.clickTestId('cloud-sync-now-btn');
  }
  await driver.waitForTestId('profile-sync-cancel-btn', { timeoutMs: 6000 });
  const progressText = await driver.getTextByTestId('profile-sync-progress-text');
  assert(
    progressText && progressText.trim().length > 0,
    `Expected non-empty sync progress text while syncing, got "${progressText}"`,
  );

  // Cancel stalled sync cleanly
  await driver.clickTestId('profile-sync-cancel-btn');
  await driver.waitForTestIdGone('profile-sync-cancel-btn', { timeoutMs: 3000 });

  // Restart sync immediately and verify clean completion
  await driver.clickTestId('cloud-sync-now-btn');
  await driver.waitFor(
    `(document.querySelector('[data-testid="cloud-sync-status-badge"]')?.innerText || '').includes('已同步')`,
    { timeoutMs: 6000, label: 'cloud sync badge synced after cancel+restart' },
  );

  // Verify Settings section & default-OFF haptics
  await driver.waitForTestId('setting-toggle-haptics', { timeoutMs: 4000 });
  await driver.waitForTestId('setting-toggle-preload-stats', { timeoutMs: 4000 });
  await driver.waitForTestId('setting-toggle-autosync', { timeoutMs: 4000 });
  await driver.waitForTestId('setting-toggle-period', { timeoutMs: 4000 });
  await driver.waitForTestId('setting-intro-mode', { timeoutMs: 4000 });

  const isSwitchOn = async (testId) =>
    driver.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(`[data-testid="${testId}"]`)});
      if (!el) return null;
      const aria = el.getAttribute('aria-checked');
      if (aria === 'true') return true;
      if (aria === 'false') return false;
      const kids = Array.from(el.querySelectorAll('div'));
      return kids.some((k) => window.getComputedStyle(k).backgroundColor === 'rgb(20, 52, 234)');
    })()`);

  const initialHapticsOn = await isSwitchOn('setting-toggle-haptics');
  assert(
    initialHapticsOn === false,
    `Expected setting-toggle-haptics to default OFF, got ${JSON.stringify(initialHapticsOn)}`,
  );

  // Toggle haptics ON + switch intro mode to quick, scroll Settings card into view & capture screenshot
  await driver.clickTestId('setting-toggle-haptics');
  await driver.waitFor(
    `(() => {
      const raw = localStorage.getItem(${JSON.stringify(`${STORAGE_PREFIX}preferences`)});
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed['mobileSettings.v1']?.hapticsEnabled === true;
    })()`,
    { timeoutMs: 3000, label: 'haptics toggled ON' },
  );
  assert(
    (await isSwitchOn('setting-toggle-haptics')) === true,
    'Expected setting-toggle-haptics visual track to switch ON (Klein blue)',
  );
  await driver.clickTestId('setting-intro-mode-quick');
  await delay(150);

  await driver.eval(`document.querySelector('[data-testid="settings-section"]')?.scrollIntoView({ block: 'center' })`);
  await delay(150);
  await driver.saveScreenshot('07-profile-settings.png');
  await driver.assertHealthyViewport('S13-profile-settings');

  // Reload page and confirm haptics ON + intro mode 'quick' persisted across reload
  await driver.navigate(driver.appUrl({ screen: 'profile' }));
  await driver.waitForTestId('setting-toggle-haptics', { timeoutMs: 8000 });
  await driver.waitFor(
    `(() => {
      const el = document.querySelector('[data-testid="setting-toggle-haptics"]');
      if (!el) return false;
      return Array.from(el.querySelectorAll('div')).some((k) => window.getComputedStyle(k).backgroundColor === 'rgb(20, 52, 234)');
    })()`,
    { timeoutMs: 4000, label: 'haptics persisted ON across reload' },
  );
  const persistedPrefs = await driver.eval(`(() => {
    const raw = localStorage.getItem(${JSON.stringify(`${STORAGE_PREFIX}preferences`)});
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed['mobileSettings.v1'] || null;
  })()`);
  assert(
    persistedPrefs && persistedPrefs.hapticsEnabled === true && persistedPrefs.introAnimationMode === 'quick',
    `Expected persisted mobileSettings.v1 to survive reload, got ${JSON.stringify(persistedPrefs)}`,
  );
  await driver.assertHealthyViewport('S13-profile-settings-reload');
}

async function scenario14PlazaZeroRomanNumerals(driver) {
  const user = makeAuthUser({
    id: 'user-beta9-plaza',
    handle: 'plaza_clean',
    displayName: '广场视觉验收员',
  });
  const fiveStorytellers = {
    items: [
      { name: '星象说书人', handle: 'st_astro', folio: '星象钟楼卷宗', count: 24 },
      { name: '灰袍说书人', handle: 'st_ash', folio: '灰袍夜话录', count: 18 },
      { name: '青铜说书人', handle: 'st_bronze', folio: '青铜魔典集', count: 15 },
      { name: '乌鸦说书人', handle: 'st_raven', folio: '渡鸦暗流记', count: 11 },
      { name: '银月说书人', handle: 'st_lunar', folio: '银月复盘社', count: 9 },
    ].map((s, idx) => ({
      handle: s.handle,
      displayName: s.name,
      folioTitle: s.folio,
      bio: `${s.folio}公开合集`,
      avatarUrl: null,
      groupBadge: null,
      isBookmarked: false,
      publicMatchCount: s.count,
      matchingMatchCount: s.count,
      goodWins: Math.ceil(s.count * 0.55),
      evilWins: Math.floor(s.count * 0.45),
      otherCount: 0,
      latestUpdatedAt: new Date(Date.parse('2026-12-30T08:00:00.000Z') - idx * 3600_000).toISOString(),
      topScripts: [{ scriptName: '暗流涌动', count: s.count }],
      previewMatches: [
        {
          clientId: `m-${s.handle}-1`,
          title: `${s.folio} · 精选对局`,
          scriptName: '暗流涌动',
          scriptVersion: null,
          playerCount: 10,
          eventCount: 22,
          winner: idx % 2 === 0 ? 'good' : 'evil',
          updatedAt: '2026-12-30T08:00:00.000Z',
        },
      ],
    })),
    totalStorytellers: 5,
    totalMatchingMatches: 77,
    availableScripts: [{ scriptName: '暗流涌动', count: 77 }],
  };

  driver.setRouteHandler(({ url }) => {
    if (url.includes('/api/capabilities')) {
      return {
        status: 200,
        body: {
          available: true,
          auth: true,
          sync: true,
          social: true,
          liveBridge: false,
          media: false,
          registrationMode: 'open',
          cosBackupConfigured: false,
          cosMediaConfigured: false,
          maintenance: null,
          authenticated: true,
          user,
        },
      };
    }
    if (url.includes('/api/social/public-storytellers')) {
      return { status: 200, body: fiveStorytellers };
    }
    if (url.includes('/api/social/public-matches')) {
      return { status: 200, body: { items: [], total: 0, page: 1, pageSize: 40, availableScripts: [] } };
    }
    return null;
  });

  await driver.resetOriginStorage({
    [SESSION_TOKEN_KEY]: 'tok_beta9_plaza_14',
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
      'authSync.cachedUser.v1': user,
    },
  });

  await driver.navigate(driver.appUrl({ screen: 'plaza' }));
  await driver.waitFor(
    `(document.body.innerText || '').includes('星象说书人') && (document.body.innerText || '').includes('银月说书人')`,
    { timeoutMs: 8000, label: '5 plaza storytellers rendered' },
  );

  // Verify ZERO Roman numeral stamps (I, II, III, IV, V...) appear anywhere in Plaza storyteller cards
  const romanCheck = await driver.eval(`(() => {
    const root = document.querySelector('[data-testid="public-plaza-screen"]') || document.body;
    const romanRe = /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)$/;
    const matches = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const txt = (node.nodeValue || '').trim();
      if (romanRe.test(txt)) {
        matches.push(txt);
      }
    }
    return matches;
  })()`);
  assert(
    romanCheck.length === 0,
    `Found unexpected Roman numeral stamps on Plaza storyteller rows: ${JSON.stringify(romanCheck)}`,
  );

  await driver.saveScreenshot('08-plaza-no-numerals.png');
  await driver.assertHealthyViewport('S14-plaza-no-numerals');
}

async function scenario15StatsBackgroundPreloadInstantOpen(driver) {
  const user = makeAuthUser({
    id: 'user-beta9-preload',
    handle: 'preload_keeper',
    displayName: '预加载大榜员',
  });
  const globalStatsUrls = [];

  driver.setRouteHandler(({ url }) => {
    if (url.includes('/api/capabilities')) {
      return {
        status: 200,
        body: {
          available: true,
          auth: true,
          sync: true,
          social: true,
          liveBridge: false,
          media: false,
          registrationMode: 'open',
          cosBackupConfigured: false,
          cosMediaConfigured: false,
          maintenance: null,
          authenticated: true,
          user,
        },
      };
    }
    if (url.includes('/api/stats/global') && !url.includes('/api/stats/global/teaser')) {
      globalStatsUrls.push(url);
      return {
        status: 200,
        delayMs: 80,
        body: makeGlobalStatsResponse('预热'),
      };
    }
    return null;
  });

  // Seed 10 local matches so both cloud + local background prewarm execute
  const summaries = {};
  const seed = {
    [SESSION_TOKEN_KEY]: 'tok_beta9_preload_15',
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
      'authSync.cachedUser.v1': user,
    },
  };
  const baseMs = Date.parse('2026-12-30T06:00:00.000Z');
  for (let i = 0; i < 10; i += 1) {
    const ts = new Date(baseMs - i * 3600_000).toISOString();
    const { match, summary } = buildMatchAndSummary({
      id: `preload-m-${i + 1}`,
      title: `预热本地局 #${i + 1}`,
      playerCount: 6,
      winner: i < 6 ? 'good' : 'evil',
      createdAt: ts,
      updatedAt: ts,
      eventCount: 2,
    });
    summaries[match.id] = summary;
    seed[`${STORAGE_PREFIX}match:${match.id}`] = match;
  }
  seed[`${STORAGE_PREFIX}matchSummaries`] = summaries;

  await driver.resetOriginStorage(seed);
  // Clear any in-flight requests that fired from the previous scenario before navigating to /__chaos_seed
  globalStatsUrls.length = 0;
  await driver.navigate(driver.appUrl({ screen: 'home' }));
  await driver.dismissIntroIfPresent();
  await driver.waitForTestId('home-featured-match', { timeoutMs: 8000 });

  // Wait for background prewarm (180ms idle delay + 80ms response) to fetch /api/stats/global
  const prewarmDeadline = Date.now() + 4000;
  while (Date.now() < prewarmDeadline && globalStatsUrls.length === 0) {
    await delay(40);
  }
  assert(
    globalStatsUrls.length >= 1,
    'Expected background prewarm to fetch /api/stats/global after idle delay',
  );
  await delay(260);

  // Open 大榜 tab -> must render immediately from prewarmed cache without prolonged spinner
  const t0 = performance.now();
  await driver.clickTestId('tab-leaderboard', { useDomClick: true });
  await driver.waitForTestId('stats-list-scripts', { timeoutMs: 1500, pollMs: 10 });
  const elapsedGlobalMs = performance.now() - t0;
  assert(
    elapsedGlobalMs < 250,
    `Opening 大榜 after background preload took ${elapsedGlobalMs.toFixed(1)}ms (>= 250ms)`,
  );
  assert(
    globalStatsUrls.length === 1,
    `Expected exactly 1 deduplicated /api/stats/global request, got ${globalStatsUrls.length}: ${JSON.stringify(globalStatsUrls)}`,
  );

  // Switch to 我的统计 -> prewarmed local stats must also render immediately
  const tLocal0 = performance.now();
  await driver.clickTestId('stats-tab-mine', { useDomClick: true });
  await driver.waitForTestId('stats-mine-content', { timeoutMs: 1500, pollMs: 10 });
  const elapsedLocalMs = performance.now() - tLocal0;
  assert(
    elapsedLocalMs < 250,
    `Opening 我的统计 after background preload took ${elapsedLocalMs.toFixed(1)}ms (>= 250ms)`,
  );
  await driver.assertHealthyViewport('S15-stats-preload');
}

async function scenario16LinearTimelineBackfillEditAndDrag(driver) {
  driver.setRouteHandler(null);
  const { match: baseMatch, summary } = buildMatchAndSummary({
    id: 'chaos-linear-match',
    title: '线性时间轴拖拽压测局',
    playerCount: 8,
    winner: null,
    eventCount: 4,
    singlePhaseEventCount: 2,
  });
  // Add a 3rd empty phase so we test multi-phase linear rendering + empty phase band
  const linearMatch = {
    ...baseMatch,
    phases: [
      ...baseMatch.phases,
      { id: 'phase-n2', kind: 'night', index: 2, label: '第 2 夜' },
    ],
  };
  const linearSummary = {
    ...summary,
    phaseCount: linearMatch.phases.length,
    currentPhaseLabel: '第 2 夜',
  };

  await driver.resetOriginStorage({
    [`${STORAGE_PREFIX}matchSummaries`]: { [linearMatch.id]: linearSummary },
    [`${STORAGE_PREFIX}match:${linearMatch.id}`]: linearMatch,
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
      'mobile.activeMatchId.v1': linearMatch.id,
    },
  });

  await driver.navigate(driver.appUrl({ screen: 'home' }));
  await driver.dismissIntroIfPresent();
  await driver.waitForTestId('home-continue-match', { timeoutMs: 8000 });
  await driver.clickTestId('home-continue-match');
  await driver.waitForTestId('grimoire-round-table', { timeoutMs: 6000 });

  await driver.clickTestId('drawer-snap-expanded');
  await driver.waitForTestId('linear-log-drag-list', { timeoutMs: 4000 });

  // 1) Assert horizontal phase-pill filter strip is completely gone
  const phaseChipCount = await driver.eval(
    `document.querySelectorAll('[data-testid^="phase-chip-"]').length`,
  );
  assert(
    phaseChipCount === 0,
    `Horizontal phase-pill strip must be removed, found ${phaseChipCount} phase-chip-* nodes`,
  );

  // 2) Assert ALL phases render linearly
  await driver.waitForTestId('linear-phase-header-phase-n1', { timeoutMs: 3000 });
  await driver.waitForTestId('linear-phase-header-phase-d1', { timeoutMs: 3000 });
  await driver.waitForTestId('linear-phase-header-phase-n2', { timeoutMs: 3000 });
  await driver.waitForTestId('linear-phase-empty-phase-n2', { timeoutMs: 3000 });

  // 3) Per-phase historical `+ 补录` on phase-n1 inserts directly into phase-n1
  await driver.clickTestId('phase-backfill-btn-phase-n1', { useDomClick: true });
  await driver.waitForTestId('quick-log-modal', { timeoutMs: 4000 });
  await driver.fillTestId('quick-log-custom-input', '首夜历史补录条目');
  await driver.clickTestId('quick-log-commit');
  await driver.waitForTestIdGone('quick-log-modal', { timeoutMs: 3000 });
  await delay(180);

  const backfillEventId = await driver.eval(`(() => {
    const raw = localStorage.getItem(${JSON.stringify(`${STORAGE_PREFIX}match:chaos-linear-match`)});
    const parsed = raw ? JSON.parse(raw) : null;
    const found = (parsed?.events || []).find((e) => (e.text || '').includes('首夜历史补录条目'));
    return found ? { id: found.id, phaseId: found.phaseId } : null;
  })()`);
  assert(
    backfillEventId && backfillEventId.phaseId === 'phase-n1',
    `Expected backfilled event in phase-n1, got ${JSON.stringify(backfillEventId)}`,
  );

  // 4) Tapping log opens log-edit-modal -> edit text & save cleanly
  await driver.clickTestId(`log-row-${backfillEventId.id}`, { useDomClick: true });
  await driver.waitForTestId('log-edit-modal', { timeoutMs: 3000 });
  await driver.waitForTestId('log-edit-save-btn', { timeoutMs: 2000 });
  await driver.waitForTestId('log-edit-delete-btn', { timeoutMs: 2000 });
  await driver.fillTestId('log-edit-input', '已编辑的首夜补录条目。');
  await driver.clickTestId('log-edit-save-btn');
  await driver.waitForTestIdGone('log-edit-modal', { timeoutMs: 3000 });
  await delay(150);

  const editedTextVisible = await driver.eval(
    `(document.querySelector('[data-testid="linear-log-drag-list"]')?.innerText || '').includes('已编辑的首夜补录条目')`,
  );
  assert(editedTextVisible, 'Edited event text did not appear in linear timeline after save');

  // 5) Drag first event in phase-n1 down via log-drag-handle-* and verify order changes cleanly
  const phaseN1Before = await driver.eval(`(() => {
    const raw = localStorage.getItem(${JSON.stringify(`${STORAGE_PREFIX}match:chaos-linear-match`)});
    const parsed = raw ? JSON.parse(raw) : null;
    return (parsed?.events || []).filter((e) => e.phaseId === 'phase-n1').map((e) => e.id);
  })()`);
  assert(phaseN1Before.length >= 3, `Expected >= 3 events in phase-n1 before drag, got ${phaseN1Before.length}`);
  const draggedId = phaseN1Before[0];

  await driver.dragTestIdByY(`log-drag-handle-${draggedId}`, 130, 12);
  await delay(250);

  const phaseN1After = await driver.eval(`(() => {
    const raw = localStorage.getItem(${JSON.stringify(`${STORAGE_PREFIX}match:chaos-linear-match`)});
    const parsed = raw ? JSON.parse(raw) : null;
    return (parsed?.events || []).filter((e) => e.phaseId === 'phase-n1').map((e) => e.id);
  })()`);
  assert(
    phaseN1After[0] !== draggedId,
    `Expected dragging log-drag-handle-${draggedId} down to reorder event: before=${JSON.stringify(phaseN1Before)}, after=${JSON.stringify(phaseN1After)}`,
  );

  await driver.saveScreenshot('09-editor-linear-timeline.png');
  await driver.assertHealthyViewport('S16-linear-timeline');
}

async function scenario17WebParityQuickLogAndPlayerRecordModals(driver) {
  driver.setRouteHandler(null);
  const { match, summary } = buildMatchAndSummary({
    id: 'chaos-composer-match',
    title: 'Web对齐记录弹窗压测局',
    playerCount: 8,
    winner: null,
    eventCount: 2,
    singlePhaseEventCount: 1,
  });

  await driver.resetOriginStorage({
    [`${STORAGE_PREFIX}matchSummaries`]: { [match.id]: summary },
    [`${STORAGE_PREFIX}match:${match.id}`]: match,
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
      'mobile.activeMatchId.v1': match.id,
    },
  });

  await driver.navigate(driver.appUrl({ screen: 'home' }));
  await driver.dismissIntroIfPresent();
  await driver.waitForTestId('home-continue-match', { timeoutMs: 8000 });
  await driver.clickTestId('home-continue-match');
  await driver.waitForTestId('grimoire-round-table', { timeoutMs: 6000 });

  // Part 1: `+ 记一笔` -> QuickLogModal Web Screenshot 4 parity
  await driver.clickTestId('thumb-add-note-btn');
  await driver.waitForTestId('quick-log-modal', { timeoutMs: 4000 });

  // Wait for modal open animation (fade/slide) to reach full opacity & stable geometry
  await driver.waitFor(
    `(() => {
      const el = document.querySelector('[data-testid="quick-log-modal"]');
      if (!el) return false;
      let node = el;
      while (node && node !== document.body) {
        const op = parseFloat(window.getComputedStyle(node).opacity);
        if (Number.isFinite(op) && op < 0.99) return false;
        node = node.parentElement;
      }
      return true;
    })()`,
    { timeoutMs: 3000, pollMs: 30, label: 'quick-log-modal full opacity' },
  );
  await delay(380);

  const requiredQuickLogIds = [
    'quick-log-custom-input',
    'quick-log-period-toggle',
    'quick-log-commit',
    'quick-log-section-global-actions',
    'quick-log-multi-player-btn',
    'quick-log-group-all-players',
    'quick-log-group-townsfolk',
    'quick-log-group-minions',
    'quick-log-group-outsiders',
    'quick-log-group-demons',
    'quick-log-group-good-players',
    'quick-log-group-evil-players',
    'quick-log-group-storyteller',
    'quick-log-global-announce-winner',
    'quick-log-global-field-stats-report',
    'quick-log-global-global-announcement',
  ];
  for (const tid of requiredQuickLogIds) {
    assert(
      await driver.hasTestId(tid),
      `QuickLogModal missing Web-parity section/control testID="${tid}"`,
    );
  }

  // Assert 2-column grid layout sits side-by-side on 390px viewport (never collapses to 1 column)
  const quickLogTwoCol = await driver.eval(`(() => {
    const a = document.querySelector('[data-testid="quick-log-group-all-players"]')?.getBoundingClientRect();
    const b = document.querySelector('[data-testid="quick-log-group-townsfolk"]')?.getBoundingClientRect();
    if (!a || !b) return null;
    return { aTop: a.top, bTop: b.top, aLeft: a.left, bLeft: b.left, topDiff: Math.abs(a.top - b.top) };
  })()`);
  assert(
    quickLogTwoCol && quickLogTwoCol.topDiff < 4 && quickLogTwoCol.bLeft > quickLogTwoCol.aLeft + 20,
    `QuickLogModal 2-column group grid collapsed: ${JSON.stringify(quickLogTwoCol)}`,
  );

  await driver.saveScreenshot('10-quick-log-global.png');
  await driver.assertHealthyViewport('S17-quick-log-modal');

  // Insert a real field stats report (alive-count) and verify it lands in match events
  await driver.clickTestId('quick-log-global-field-stats-report', { useDomClick: true });
  await driver.waitForTestId('field-stats-option-alive-count', { timeoutMs: 3000 });
  await driver.clickTestId('field-stats-option-alive-count', { useDomClick: true });
  await driver.waitForTestIdGone('quick-log-modal', { timeoutMs: 3000 });
  await delay(180);

  const statsEventInserted = await driver.eval(`(() => {
    const raw = localStorage.getItem(${JSON.stringify(`${STORAGE_PREFIX}match:chaos-composer-match`)});
    const parsed = raw ? JSON.parse(raw) : null;
    return (parsed?.events || []).some((e) => (e.text || '').includes('存活'));
  })()`);
  assert(statsEventInserted, 'Inserting field stats report did not persist a stats report event');

  // Part 2: Tap a seat -> PlayerRecordModal Web Screenshot 5 parity
  await driver.clickTestId('drawer-snap-collapsed', { useDomClick: true });
  await delay(220);
  await driver.clickTestId('seat-node-seat-1', { useDomClick: true });
  await driver.waitForTestId('player-record-modal', { timeoutMs: 4000 });

  await driver.waitForTestId('player-tab-abilities', { timeoutMs: 3000 });
  await driver.waitForTestId('player-tab-free', { timeoutMs: 3000 });
  await driver.waitForTestId('player-open-seat-manage-btn', { timeoutMs: 3000 });

  // Switch to `自由记录` tab and verify all 9 actions + switch-to-global button
  await driver.clickTestId('player-tab-free');
  await driver.waitForTestId('player-record-input', { timeoutMs: 3000 });

  // Wait for modal open animation (fade/slide) to reach full opacity & stable geometry
  await driver.waitFor(
    `(() => {
      const el = document.querySelector('[data-testid="player-record-modal"]');
      if (!el) return false;
      let node = el;
      while (node && node !== document.body) {
        const op = parseFloat(window.getComputedStyle(node).opacity);
        if (Number.isFinite(op) && op < 0.99) return false;
        node = node.parentElement;
      }
      return true;
    })()`,
    { timeoutMs: 3000, pollMs: 30, label: 'player-record-modal full opacity' },
  );
  await delay(380);

  const requiredFreeActionIds = [
    'player-record-commit',
    'player-action-choose',
    'player-action-learn',
    'player-action-nomination',
    'player-action-status',
    'player-action-death',
    'player-action-role-change',
    'player-action-claim-role',
    'player-action-ability-change',
    'player-action-custom',
    'player-switch-to-global-btn',
  ];
  for (const tid of requiredFreeActionIds) {
    assert(
      await driver.hasTestId(tid),
      `PlayerRecordModal free tab missing Web-parity testID="${tid}"`,
    );
  }

  // Assert 2-column 9-action grid sits side-by-side on 390px viewport
  const playerTwoCol = await driver.eval(`(() => {
    const a = document.querySelector('[data-testid="player-action-choose"]')?.getBoundingClientRect();
    const b = document.querySelector('[data-testid="player-action-learn"]')?.getBoundingClientRect();
    if (!a || !b) return null;
    return { aTop: a.top, bTop: b.top, aLeft: a.left, bLeft: b.left, topDiff: Math.abs(a.top - b.top) };
  })()`);
  assert(
    playerTwoCol && playerTwoCol.topDiff < 4 && playerTwoCol.bLeft > playerTwoCol.aLeft + 20,
    `PlayerRecordModal 2-column action grid collapsed: ${JSON.stringify(playerTwoCol)}`,
  );

  await driver.saveScreenshot('11-player-record-free.png');
  await driver.assertHealthyViewport('S17-player-record-free');

  // Verify switching from PlayerRecordModal -> QuickLogModal works seamlessly
  await driver.clickTestId('player-switch-to-global-btn', { useDomClick: true });
  await driver.waitForTestIdGone('player-record-modal', { timeoutMs: 3000 });
  await driver.waitForTestId('quick-log-modal', { timeoutMs: 3000 });
  await driver.clickTestId('quick-log-close');
  await driver.waitForTestIdGone('quick-log-modal', { timeoutMs: 3000 });
  await driver.assertHealthyViewport('S17-switch-to-global');
}

/* -------------------------------------------------------------------------- */
/* Beta.10 Permanent Regression Scenarios (18 - 22)                           */
/* -------------------------------------------------------------------------- */

async function scenario18Intro1000msAndInstantTapFastForward(driver) {
  driver.setRouteHandler(null);
  await driver.cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
  });

  // Part A: Tap anywhere via mousePressed (onPressIn) -> < 200ms instant skip with zero 150ms fade stall
  await driver.resetOriginStorage({
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
    },
  });
  await driver.navigate(driver.appUrl({ intro: '1' }));
  await driver.waitForTestId('horological-intro-curtain', { timeoutMs: 6000 });
  await delay(140);

  const pressT0 = performance.now();
  await driver.cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: 195,
    y: 422,
  });
  await driver.cdp.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: 195,
    y: 422,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  await driver.waitForTestIdGone('horological-intro-curtain', {
    timeoutMs: 1200,
    pollMs: 10,
  });
  await driver.waitForTestId('gothic-bottom-bar', {
    timeoutMs: 1200,
    pollMs: 10,
  });
  const skipElapsedMs = performance.now() - pressT0;
  await driver.cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: 195,
    y: 422,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });

  assert(
    skipElapsedMs < 200,
    `Intro instant tap-anywhere fast-forward took ${skipElapsedMs.toFixed(1)}ms (>= 200ms — possible 150ms fade stall)`,
  );
  await driver.assertHealthyViewport('S18-intro-instant-skip');

  // Part B: Untapped full intro finishes cleanly around 1000ms (well within 1850ms failsafe window)
  await driver.resetOriginStorage({
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
    },
  });
  await driver.navigate(driver.appUrl({ intro: '1' }));
  await driver.waitForTestId('horological-intro-curtain', { timeoutMs: 6000 });
  const autoT0 = performance.now();
  await driver.waitForTestIdGone('horological-intro-curtain', {
    timeoutMs: 2500,
    pollMs: 20,
  });
  const autoElapsedMs = performance.now() - autoT0;
  assert(
    autoElapsedMs < 1850,
    `Intro 1000ms auto-completion took ${autoElapsedMs.toFixed(1)}ms (>= 1850ms)`,
  );
  await driver.waitForTestId('gothic-bottom-bar', { timeoutMs: 3000 });
  await driver.assertHealthyViewport('S18-intro-auto-1000ms');
}

async function scenario19EditorInsertImageAndLightbox(driver) {
  const user = makeAuthUser({
    id: 'user-s19-media',
    handle: 'media_keeper',
    displayName: '插图验收员',
    avatarUrl: '/__chaos_img/avatar.png',
  });
  const mediaUploadSteps = [];
  const publicEventImageUrl = `${driver.origin}/__chaos_img/event-note.png`;

  driver.setRouteHandler(({ url, method }) => {
    if (url.includes('/api/capabilities')) {
      return {
        status: 200,
        body: {
          available: true,
          auth: true,
          sync: true,
          social: true,
          liveBridge: false,
          media: true,
          registrationMode: 'open',
          cosBackupConfigured: false,
          cosMediaConfigured: true,
          maintenance: null,
          authenticated: true,
          user,
        },
      };
    }
    if (url.includes('/api/media/presign') && method === 'POST') {
      mediaUploadSteps.push('presign');
      return {
        status: 201,
        body: {
          assetId: 'asset-s19-note',
          cosKey: 'users/media_keeper/event/asset-s19-note.jpg',
          putUrl: `${driver.origin}/api/mock-cos-upload/asset-s19-note`,
          publicUrl: publicEventImageUrl,
          contentType: 'image/jpeg',
          expiresSec: 300,
        },
      };
    }
    if (url.includes('/api/mock-cos-upload/asset-s19-note') && method === 'PUT') {
      mediaUploadSteps.push('put');
      return { status: 200, body: {} };
    }
    if (url.includes('/api/media/asset-s19-note/confirm') && method === 'POST') {
      mediaUploadSteps.push('confirm');
      return {
        status: 200,
        body: {
          asset: {
            id: 'asset-s19-note',
            kind: 'event_image',
            cosKey: 'users/media_keeper/event/asset-s19-note.jpg',
            contentType: 'image/jpeg',
            byteSize: 2048,
            status: 'confirmed',
            createdAt: '2026-12-30T08:00:00.000Z',
          },
          publicUrl: publicEventImageUrl,
          usedMediaBytes: 2048,
          quotaMediaBytes: 52_428_800,
          avatarUrl: null,
        },
      };
    }
    return null;
  });

  const { match, summary } = buildMatchAndSummary({
    id: 'chaos-s19-media-match',
    title: '日志插图与灯箱验收局',
    playerCount: 8,
    winner: null,
    eventCount: 2,
    singlePhaseEventCount: 1,
  });

  await driver.resetOriginStorage({
    [SESSION_TOKEN_KEY]: 'tok_s19_media',
    [`${STORAGE_PREFIX}matchSummaries`]: { [match.id]: summary },
    [`${STORAGE_PREFIX}match:${match.id}`]: match,
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
      'mobile.activeMatchId.v1': match.id,
      'authSync.cachedUser.v1': user,
    },
  });

  await driver.navigate(driver.appUrl({ screen: 'home' }));
  await driver.dismissIntroIfPresent();
  await driver.waitForTestId('home-continue-match', { timeoutMs: 8000 });
  await driver.clickTestId('home-continue-match');
  await driver.waitForTestId('grimoire-round-table', { timeoutMs: 6000 });

  await driver.clickTestId('drawer-snap-expanded');
  await driver.waitForTestId('editor-insert-image-btn', { timeoutMs: 4000 });
  assert(
    !(await driver.hasTestId('thumb-storyteller-btn')),
    'Replaced 说书人 button (thumb-storyteller-btn) must not exist in MatchGrimoireScreen',
  );
  const insertBtnText = await driver.getTextByTestId('editor-insert-image-btn');
  assert(
    insertBtnText && insertBtnText.includes('插入图片'),
    `Expected editor-insert-image-btn to read "插入图片", got "${insertBtnText}"`,
  );

  // Intercept Web <input type="file"> triggered by pickMultipleImages so the real FileReader + canvas pipeline runs cleanly
  await driver.eval(`(() => {
    const b64 = ${JSON.stringify(CHAOS_EVENT_NOTE_BASE64)};
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const origClick = HTMLInputElement.prototype.click;
    window.__chaosOrigFileClick = origClick;
    HTMLInputElement.prototype.click = function(...args) {
      if (this.type === 'file') {
        const dt = new DataTransfer();
        const file = new File([bytes], 'grimoire-note.png', { type: 'image/png' });
        dt.items.add(file);
        Object.defineProperty(this, 'files', { value: dt.files, configurable: true });
        setTimeout(() => {
          this.dispatchEvent(new Event('change', { bubbles: true }));
        }, 10);
        return;
      }
      return origClick.apply(this, args);
    };
  })()`);

  await driver.clickTestId('editor-insert-image-btn');
  await driver.waitForModalSettled('image-insert-modal');

  // Pick a photo and enter caption
  await driver.clickTestId('image-insert-pick-btn');
  await driver.waitForTestId('image-insert-thumb-0', { timeoutMs: 6000 });
  await driver.fillTestId('image-insert-caption-input', '首夜魔典实拍留档');
  await delay(180);

  await driver.saveScreenshot('14-editor-insert-image.png');
  await driver.assertHealthyViewport('S19-editor-insert-image-modal');

  // Commit image event (triggers COS presign -> PUT -> confirm)
  await driver.clickTestId('image-insert-commit-btn');
  await driver.waitForTestIdGone('image-insert-modal', { timeoutMs: 6000 });
  await delay(200);

  assert(
    mediaUploadSteps.join('>') === 'presign>put>confirm',
    `Expected COS upload sequence presign>put>confirm, got ${JSON.stringify(mediaUploadSteps)}`,
  );

  // Thumbnail renders in LogDragList
  await driver.waitFor(
    `Boolean(document.querySelector('[data-testid^="log-image-thumb-"]'))`,
    { timeoutMs: 5000, label: 'log-image-thumb rendered in LogDragList' },
  );
  const logThumbId = await driver.eval(
    `document.querySelector('[data-testid^="log-image-thumb-"]')?.getAttribute('data-testid') || null`,
  );
  assert(logThumbId, 'Missing log-image-thumb-* element after committing image event');

  // Tap thumbnail -> opens ImageLightboxModal
  await driver.clickTestId(logThumbId, { useDomClick: true });
  await driver.waitForModalSettled('image-lightbox-modal');
  await driver.waitForTestId('image-lightbox-active-img', { timeoutMs: 4000 });
  await driver.waitForTestId('image-lightbox-close', { timeoutMs: 4000 });
  const lightboxCaption = await driver.getTextByTestId('image-lightbox-caption');
  assert(
    lightboxCaption && lightboxCaption.includes('首夜魔典实拍留档'),
    `Expected lightbox caption to contain "首夜魔典实拍留档", got "${lightboxCaption}"`,
  );

  await driver.saveScreenshot('15-image-lightbox.png');
  await driver.assertHealthyViewport('S19-image-lightbox');

  await driver.clickTestId('image-lightbox-close');
  await driver.waitForTestIdGone('image-lightbox-modal', { timeoutMs: 3000 });

  // Verify thumbnail ALSO renders in ReplayGrimoireScreen (both active bubble & phase log) and opens ImageLightboxModal
  await driver.navigate(driver.appUrl({ screen: 'home' }));
  await driver.dismissIntroIfPresent();
  await driver.waitForTestId('home-open-replay', { timeoutMs: 8000 });
  await driver.clickTestId('home-open-replay');
  await driver.waitForTestId('replay-grimoire-screen', { timeoutMs: 6000 });

  // Step forward to the newly inserted image event in phase-d1 (step 3/3)
  await driver.clickTestId('replay-phase-anchor-phase-d1', { useDomClick: true });
  await driver.clickTestId('replay-next-btn', { useDomClick: true });
  await driver.waitForTestId('replay-bubble-images', { timeoutMs: 4000 });
  await driver.waitFor(
    `Boolean(document.querySelector('[data-testid^="replay-log-image-thumb-"]'))`,
    { timeoutMs: 6000, label: 'replay-log-image-thumb rendered in ReplayGrimoireScreen' },
  );
  const replayThumbId = await driver.eval(
    `document.querySelector('[data-testid^="replay-log-image-thumb-"]')?.getAttribute('data-testid') || null`,
  );
  assert(replayThumbId, 'Missing replay-log-image-thumb-* in ReplayGrimoireScreen');
  await driver.clickTestId(replayThumbId, { useDomClick: true });
  await driver.waitForModalSettled('image-lightbox-modal');
  await driver.clickTestId('image-lightbox-close');
  await driver.waitForTestIdGone('image-lightbox-modal', { timeoutMs: 3000 });
  await driver.assertHealthyViewport('S19-replay-image-lightbox');
}

async function scenario20ProfileEditAvatarSettingsAndTrash(driver) {
  let currentUser = makeAuthUser({
    id: 'user-s20-profile',
    handle: 'profile_keeper',
    displayName: '初始说书人',
    folioTitle: '初始魔典手札',
    bio: '初始简介',
    avatarUrl: '/__chaos_img/avatar.png',
    statsOptIn: true,
  });

  const { match: trashedMatch } = buildMatchAndSummary({
    id: 'trash-match-s20',
    title: '回收站测试暗流局',
    playerCount: 10,
    winner: 'good',
    eventCount: 2,
  });

  let trashItems = [
    {
      kind: 'matches',
      clientId: trashedMatch.id,
      title: trashedMatch.title,
      deletedAt: '2026-12-29T18:00:00.000Z',
      expiresAt: '2027-01-28T18:00:00.000Z',
      scriptName: '暗流涌动',
      playerCount: 10,
    },
  ];
  let profilePatchPayload = null;
  let statsOptInPatchPayload = null;
  let restoredTrashId = null;
  let profileMeGetCount = 0;

  driver.setRouteHandler(({ url, method, postData }) => {
    if (url.includes('/api/capabilities')) {
      return {
        status: 200,
        body: {
          available: true,
          auth: true,
          sync: true,
          social: true,
          liveBridge: false,
          media: true,
          registrationMode: 'open',
          cosBackupConfigured: false,
          cosMediaConfigured: true,
          maintenance: null,
          authenticated: true,
          user: currentUser,
        },
      };
    }
    if (url.includes('/api/auth/me') && method === 'GET') {
      profileMeGetCount += 1;
      return { status: 200, body: { authenticated: true, user: currentUser } };
    }
    if (url.includes('/api/auth/me') && method === 'PATCH') {
      profilePatchPayload = postData ? JSON.parse(postData) : {};
      currentUser = {
        ...currentUser,
        ...(profilePatchPayload.displayName !== undefined ? { displayName: profilePatchPayload.displayName } : {}),
        ...(profilePatchPayload.folioTitle !== undefined ? { folioTitle: profilePatchPayload.folioTitle } : {}),
        ...(profilePatchPayload.bio !== undefined ? { bio: profilePatchPayload.bio } : {}),
        ...(profilePatchPayload.profileVisibility !== undefined ? { profileVisibility: profilePatchPayload.profileVisibility } : {}),
      };
      return { status: 200, body: { user: currentUser } };
    }
    if (url.includes('/api/stats/global/preferences') && method === 'PATCH') {
      statsOptInPatchPayload = postData ? JSON.parse(postData) : {};
      currentUser = {
        ...currentUser,
        statsOptIn: Boolean(statsOptInPatchPayload.statsOptIn),
      };
      return {
        status: 200,
        body: {
          statsOptIn: currentUser.statsOptIn,
          statsExcluded: !currentUser.statsOptIn,
          totalCloudMatches: 5,
          includedMatches: currentUser.statsOptIn ? 5 : 0,
          eligibleIncludedMatches: currentUser.statsOptIn ? 5 : 0,
          unincludedEligibleMatches: currentUser.statsOptIn ? 0 : 5,
          matches: [],
        },
      };
    }
    if (url.includes('/api/sync/bootstrap')) {
      return {
        status: 200,
        body: {
          incremental: false,
          hasCloudData: restoredTrashId !== null,
          cursor: '2026-12-30T08:10:00.000Z',
          serverTime: '2026-12-30T08:10:00.000Z',
          trashCount: trashItems.length,
          usage: {
            usedMatches: restoredTrashId ? 1 : 0,
            quotaMatches: 500,
            usedScripts: 0,
            quotaScripts: 200,
            trashMatches: trashItems.length,
            trashScripts: 0,
          },
          matches: restoredTrashId
            ? [
                {
                  clientId: trashedMatch.id,
                  version: 3,
                  serverUpdatedAt: '2026-12-30T08:10:00.000Z',
                  deletedAt: null,
                  match: trashedMatch,
                },
              ]
            : [],
          scripts: [],
          preferences: null,
        },
      };
    }
    if (url.includes('/api/sync/trash/matches/trash-match-s20/restore') && method === 'POST') {
      restoredTrashId = 'trash-match-s20';
      trashItems = [];
      return {
        status: 200,
        body: {
          ok: true,
          version: 3,
          serverUpdatedAt: '2026-12-30T08:10:00.000Z',
          usage: { usedMatches: 1, quotaMatches: 500, usedScripts: 0, quotaScripts: 200, trashMatches: 0, trashScripts: 0 },
        },
      };
    }
    if (url.includes('/api/sync/trash') && method === 'GET') {
      return {
        status: 200,
        body: {
          items: trashItems,
          usage: { usedMatches: 0, quotaMatches: 500, usedScripts: 0, quotaScripts: 200, trashMatches: trashItems.length, trashScripts: 0 },
        },
      };
    }
    return null;
  });

  await driver.resetOriginStorage({
    [SESSION_TOKEN_KEY]: 'tok_s20_profile',
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
      'authSync.cachedUser.v1': currentUser,
    },
  });

  await driver.navigate(driver.appUrl({ screen: 'profile' }));
  await driver.waitForTestId('profile-user-avatar', { timeoutMs: 8000 });
  await driver.waitForTestId('profile-edit-btn', { timeoutMs: 8000 });
  await driver.waitForTestId('profile-user-bio', { timeoutMs: 4000 });
  await driver.waitForTestId('profile-media-quota', { timeoutMs: 4000 });
  await driver.waitForTestId('profile-recovery-remaining', { timeoutMs: 4000 });
  assert(
    profileMeGetCount >= 1,
    `Expected GET /api/auth/me refresh on entering profile screen, got ${profileMeGetCount}`,
  );

  // Verify UserAvatar actually loaded our real PNG image (relative URL resolved cleanly)
  await driver.waitFor(
    `(() => {
      const container = document.querySelector('[data-testid="profile-user-avatar"]');
      if (!container) return false;
      const img = container.querySelector('img');
      return Boolean(img && img.complete && img.naturalWidth > 0);
    })()`,
    { timeoutMs: 5000, label: 'profile UserAvatar img loaded' },
  );

  // Open ProfileEditModal, edit displayName & bio, capture settled screenshot, save via PATCH /api/auth/me
  await driver.clickTestId('profile-edit-btn');
  await driver.waitForModalSettled('profile-edit-modal');
  await driver.fillTestId('profile-edit-displayname-input', '克莱因说书人');
  await driver.fillTestId('profile-edit-bio-input', '构成几何复盘档案');
  await delay(150);

  await driver.saveScreenshot('12-profile-edit-avatar.png');
  await driver.assertHealthyViewport('S20-profile-edit-modal');

  await driver.clickTestId('profile-edit-save-btn');
  await driver.waitForTestIdGone('profile-edit-modal', { timeoutMs: 5000 });
  assert(
    profilePatchPayload && profilePatchPayload.displayName === '克莱因说书人',
    `Expected PATCH /api/auth/me with displayName="克莱因说书人", got ${JSON.stringify(profilePatchPayload)}`,
  );
  await driver.waitFor(
    `(document.body.innerText || '').includes('克莱因说书人')`,
    { timeoutMs: 4000, label: 'updated displayName visible on profile screen' },
  );

  // Grouped Settings: verify all 4 groups, switch defaultSeatCount=15, logDensity=compact, toggle statsOptIn=false
  for (const grp of ['settings-group-startup', 'settings-group-setup', 'settings-group-export', 'settings-group-privacy']) {
    await driver.waitForTestId(grp, { timeoutMs: 4000 });
  }
  await driver.clickTestId('setting-seat-count-15', { useDomClick: true });
  await driver.clickTestId('setting-log-density-compact', { useDomClick: true });
  await driver.clickTestId('setting-toggle-stats-optin', { useDomClick: true });

  await driver.waitFor(
    `(() => {
      const raw = localStorage.getItem(${JSON.stringify(`${STORAGE_PREFIX}preferences`)});
      const parsed = raw ? JSON.parse(raw) : {};
      const s = parsed['mobileSettings.v1'];
      return Boolean(s && s.defaultSeatCount === 15 && s.logDensity === 'compact');
    })()`,
    { timeoutMs: 4000, label: 'defaultSeatCount=15 and logDensity=compact saved' },
  );
  await delay(250);
  assert(
    statsOptInPatchPayload && statsOptInPatchPayload.statsOptIn === false,
    `Expected PATCH /api/stats/global/preferences with statsOptIn=false, got ${JSON.stringify(statsOptInPatchPayload)}`,
  );

  // CloudTrashModal restore
  await driver.clickTestId('profile-cloud-trash-btn', { useDomClick: true });
  await driver.waitForModalSettled('cloud-trash-modal');
  await driver.waitForTestId('trash-restore-trash-match-s20', { timeoutMs: 5000 });
  await driver.clickTestId('trash-restore-trash-match-s20', { useDomClick: true });
  await driver.waitForTestIdGone('trash-item-trash-match-s20', { timeoutMs: 5000 });
  assert(restoredTrashId === 'trash-match-s20', 'CloudTrashModal restore endpoint was not called');
  await driver.clickTestId('cloud-trash-close-btn');
  await driver.waitForTestIdGone('cloud-trash-modal', { timeoutMs: 3000 });

  // Verify defaultSeatCount=15 propagated into NewMatchModal!
  await driver.clickTestId('tab-new');
  await driver.waitForModalSettled('new-match-modal');
  const newMatchText = await driver.getTextByTestId('new-match-modal');
  assert(
    newMatchText && newMatchText.includes('15 人'),
    `Expected defaultSeatCount=15 to propagate into NewMatchModal, got snippet="${(newMatchText || '').slice(0, 160)}"`,
  );
  await driver.clickTestId('new-match-close');
  await driver.waitForTestIdGone('new-match-modal', { timeoutMs: 3000 });
  await driver.assertHealthyViewport('S20-profile-settings-trash-newmatch');
}

async function scenario21HomeSearchFilter25AndMatchInfoShare(driver) {
  const user = makeAuthUser({
    id: 'user-s21-home',
    handle: 'home_keeper',
    displayName: '首页手札员',
    avatarUrl: '/__chaos_img/avatar.png',
  });

  // Seed 25 matches: 1 featured ongoing + 12 finished + 12 ongoing
  const summaries = {};
  const seed = {
    [SESSION_TOKEN_KEY]: 'tok_s21_home',
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
      'authSync.cachedUser.v1': user,
    },
  };
  const baseMs = Date.parse('2026-12-30T08:00:00.000Z');
  for (let i = 1; i <= 25; i += 1) {
    const id = `m21-${String(i).padStart(2, '0')}`;
    const ts = new Date(baseMs - i * 3600_000).toISOString();
    const isOngoing = i === 1 || i >= 14;
    const title =
      i === 1
        ? '暗流旗舰进行局'
        : isOngoing
          ? `梦陨夜话进行局 #${i}`
          : `黯月终局复盘 #${i}`;
    const { match, summary } = buildMatchAndSummary({
      id,
      title,
      playerCount: 10,
      winner: isOngoing ? null : i % 2 === 0 ? 'good' : 'evil',
      createdAt: ts,
      updatedAt: ts,
      eventCount: 2,
    });
    summaries[id] = summary;
    seed[`${STORAGE_PREFIX}match:${id}`] = match;
  }
  seed[`${STORAGE_PREFIX}matchSummaries`] = summaries;

  const visibilityMap = new Map([
    ['m21-02', 'public'],
    ['m21-03', 'public'],
  ]);
  const createdShares = [];
  let visibilityPatchCall = null;
  let shareCreatePayload = null;

  driver.setRouteHandler(({ url, method, postData }) => {
    if (url.includes('/api/capabilities')) {
      return {
        status: 200,
        body: {
          available: true,
          auth: true,
          sync: true,
          social: true,
          liveBridge: false,
          media: true,
          registrationMode: 'open',
          cosBackupConfigured: false,
          cosMediaConfigured: true,
          maintenance: null,
          authenticated: true,
          user,
        },
      };
    }
    if (url.includes('/api/social/my-matches')) {
      return {
        status: 200,
        body: {
          items: Array.from(visibilityMap.entries()).map(([clientId, visibility]) => ({
            clientId,
            visibility,
            updatedAt: '2026-12-30T08:00:00.000Z',
          })),
        },
      };
    }
    if (url.includes('/api/social/visibility/match/') && method === 'PATCH') {
      const clientId = decodeURIComponent(url.split('/api/social/visibility/match/')[1].split('?')[0]);
      const body = postData ? JSON.parse(postData) : {};
      visibilityMap.set(clientId, body.visibility);
      visibilityPatchCall = { clientId, visibility: body.visibility };
      return {
        status: 200,
        body: {
          ok: true,
          visibility: body.visibility,
          serverUpdatedAt: '2026-12-30T08:05:00.000Z',
        },
      };
    }
    if (url.includes('/api/shares') && method === 'GET') {
      return { status: 200, body: { items: createdShares } };
    }
    if (url.includes('/api/shares') && method === 'POST') {
      shareCreatePayload = postData ? JSON.parse(postData) : {};
      const share = {
        slug: 'beta10-share-xyz',
        kind: 'match',
        clientId: shareCreatePayload.clientId || 'm21-01',
        title: '暗流旗舰已重命名局',
        hasPasscode: Boolean(shareCreatePayload.passcode),
        defaultBlind: false,
        allowImport: true,
        viewCount: 0,
        expiresAt: null,
        createdAt: '2026-12-30T08:06:00.000Z',
        updatedAt: '2026-12-30T08:06:00.000Z',
      };
      createdShares.push(share);
      return { status: 201, body: { share } };
    }
    if (url.includes('/api/sync/matches/') && method === 'PUT') {
      return {
        status: 200,
        body: {
          ok: true,
          clientId: 'm21-01',
          version: 2,
          serverUpdatedAt: '2026-12-30T08:05:00.000Z',
          created: false,
          deduped: false,
          usage: { usedMatches: 25, quotaMatches: 500, usedScripts: 0, quotaScripts: 200, trashMatches: 0, trashScripts: 0 },
        },
      };
    }
    return null;
  });

  await driver.resetOriginStorage(seed);
  await driver.navigate(driver.appUrl({ screen: 'home' }));
  await driver.dismissIntroIfPresent();
  await driver.waitForTestId('home-archive-search', { timeoutMs: 8000 });
  await driver.waitForTestId('home-filter-all', { timeoutMs: 4000 });
  await driver.waitForTestId('home-filter-ongoing', { timeoutMs: 4000 });
  await driver.waitForTestId('home-filter-finished', { timeoutMs: 4000 });
  await driver.waitForTestId('home-filter-public', { timeoutMs: 4000 });

  // Wait for silent visibility fetch to settle
  await delay(250);

  // Filter: public -> only 2 public matches
  await driver.clickTestId('home-filter-public', { useDomClick: true });
  await driver.waitFor(
    `(document.body.innerText || '').includes('黯月终局复盘 #2') && !(document.body.innerText || '').includes('梦陨夜话进行局 #20')`,
    { timeoutMs: 4000, label: 'home-filter-public filters to public matches' },
  );

  // Filter: ongoing -> shows ongoing, excludes finished
  await driver.clickTestId('home-filter-ongoing', { useDomClick: true });
  await driver.waitFor(
    `(document.body.innerText || '').includes('梦陨夜话进行局 #14') && !(document.body.innerText || '').includes('黯月终局复盘 #2')`,
    { timeoutMs: 4000, label: 'home-filter-ongoing filters ongoing matches' },
  );

  // Filter: finished -> shows finished
  await driver.clickTestId('home-filter-finished', { useDomClick: true });
  await driver.waitFor(
    `(document.body.innerText || '').includes('黯月终局复盘 #2')`,
    { timeoutMs: 4000, label: 'home-filter-finished filters finished matches' },
  );

  // Filter: all + search across 25 matches
  await driver.clickTestId('home-filter-all', { useDomClick: true });
  await driver.fillTestId('home-archive-search', '梦陨夜话进行局 #20');
  await driver.waitFor(
    `(document.body.innerText || '').includes('梦陨夜话进行局 #20') && !(document.body.innerText || '').includes('黯月终局复盘 #2')`,
    { timeoutMs: 4000, label: 'home-archive-search narrows 25 matches' },
  );
  await driver.fillTestId('home-archive-search', '');
  await delay(150);

  // Open MatchInfoShareModal from featured card
  await driver.clickTestId('home-featured-share-btn', { useDomClick: true });
  await driver.waitForModalSettled('match-info-share-modal');

  // 1) Edit title & save
  await driver.fillTestId('match-info-title-input', '暗流旗舰已重命名局');
  await driver.clickTestId('match-info-save-title-btn');
  await delay(200);

  // 2) Toggle public visibility
  await driver.clickTestId('match-info-visibility-toggle', { useDomClick: true });
  await driver.waitFor(
    `true`,
    { timeoutMs: 100 },
  );
  await delay(250);
  assert(
    visibilityPatchCall &&
      visibilityPatchCall.clientId === 'm21-01' &&
      visibilityPatchCall.visibility === 'public',
    `Expected visibility PATCH to public for m21-01, got ${JSON.stringify(visibilityPatchCall)}`,
  );

  // 3) Create share link with passcode
  await driver.fillTestId('match-share-passcode-input', '2026');
  await driver.clickTestId('match-share-create-btn', { useDomClick: true });
  await driver.waitForTestId('match-share-copy-beta10-share-xyz', { timeoutMs: 5000 });
  assert(
    shareCreatePayload && shareCreatePayload.passcode === '2026',
    `Expected POST /api/shares with passcode="2026", got ${JSON.stringify(shareCreatePayload)}`,
  );

  await driver.saveScreenshot('13-home-search-share.png');
  await driver.assertHealthyViewport('S21-match-info-share-modal');

  await driver.clickTestId('match-info-close');
  await driver.waitForTestIdGone('match-info-share-modal', { timeoutMs: 3000 });

  await driver.waitFor(
    `(document.body.innerText || '').includes('暗流旗舰已重命名局')`,
    { timeoutMs: 4000, label: 'renamed title visible on Home' },
  );
  await driver.assertHealthyViewport('S21-home-after-share');
}

async function scenario22PlazaAvatarsBookmarksForkAndStatsDrilldown(driver) {
  const user = makeAuthUser({
    id: 'user-s22-social',
    handle: 'social_keeper',
    displayName: '广场大榜验收员',
    avatarUrl: '/__chaos_img/avatar.png',
  });

  const { match: forkSourceMatch } = buildMatchAndSummary({
    id: 'plaza-fork-m1',
    title: '克莱因经典暗流局',
    playerCount: 10,
    winner: 'good',
    eventCount: 4,
  });

  const storytellersPayload = {
    items: [
      {
        handle: 'st_klein',
        displayName: '克莱因大师',
        folioTitle: '克莱因钟楼卷宗',
        bio: '几何复盘精选',
        avatarUrl: '/__chaos_img/avatar.png',
        groupBadge: null,
        isBookmarked: false,
        publicMatchCount: 28,
        matchingMatchCount: 28,
        goodWins: 16,
        evilWins: 12,
        otherCount: 0,
        latestUpdatedAt: '2026-12-30T08:00:00.000Z',
        topScripts: [{ scriptName: '暗流涌动', count: 18 }],
        previewMatches: [
          {
            clientId: 'plaza-fork-m1',
            title: '克莱因经典暗流局',
            scriptName: '暗流涌动',
            scriptVersion: null,
            playerCount: 10,
            eventCount: 24,
            winner: 'good',
            updatedAt: '2026-12-30T08:00:00.000Z',
          },
        ],
      },
      {
        handle: 'st_obsidian',
        displayName: '曜石说书人',
        folioTitle: '曜石夜话集',
        bio: '深夜暗流合集',
        avatarUrl: '/__chaos_img/avatar.png',
        groupBadge: null,
        isBookmarked: false,
        publicMatchCount: 14,
        matchingMatchCount: 14,
        goodWins: 7,
        evilWins: 7,
        otherCount: 0,
        latestUpdatedAt: '2026-12-29T20:00:00.000Z',
        topScripts: [{ scriptName: '黯月初升', count: 14 }],
        previewMatches: [
          {
            clientId: 'plaza-obs-m1',
            title: '曜石黯月夜话',
            scriptName: '黯月初升',
            scriptVersion: null,
            playerCount: 12,
            eventCount: 30,
            winner: 'evil',
            updatedAt: '2026-12-29T20:00:00.000Z',
          },
        ],
      },
    ],
    totalStorytellers: 2,
    totalMatchingMatches: 42,
    availableScripts: [
      { scriptName: '暗流涌动', count: 28 },
      { scriptName: '黯月初升', count: 14 },
    ],
  };

  let bookmarkPostCalled = false;
  const globalStatsWithAvatar = makeGlobalStatsResponse('大榜');
  globalStatsWithAvatar.contributors = [
    {
      handle: 'st_klein',
      displayName: '克莱因大师',
      avatarUrl: '/__chaos_img/avatar.png',
      groupBadge: null,
      eligibleMatches: 42,
      goodRate: 57.0,
    },
  ];

  driver.setRouteHandler(({ url, method }) => {
    if (url.includes('/api/capabilities')) {
      return {
        status: 200,
        body: {
          available: true,
          auth: true,
          sync: true,
          social: true,
          liveBridge: false,
          media: true,
          registrationMode: 'open',
          cosBackupConfigured: false,
          cosMediaConfigured: true,
          maintenance: null,
          authenticated: true,
          user,
        },
      };
    }
    if (url.includes('/api/social/public-storytellers')) {
      return { status: 200, body: storytellersPayload };
    }
    if (url.includes('/api/social/public-matches')) {
      return {
        status: 200,
        body: {
          items: [
            {
              clientId: 'plaza-fork-m1',
              title: '克莱因经典暗流局',
              scriptName: '暗流涌动',
              scriptVersion: null,
              playerCount: 10,
              eventCount: 24,
              winner: 'good',
              createdAt: '2026-12-30T08:00:00.000Z',
              updatedAt: '2026-12-30T08:00:00.000Z',
              author: {
                handle: 'st_klein',
                displayName: '克莱因大师',
                avatarUrl: '/__chaos_img/avatar.png',
                groupBadge: null,
              },
            },
          ],
          total: 1,
          page: 1,
          pageSize: 40,
          availableScripts: [{ scriptName: '暗流涌动', count: 1 }],
        },
      };
    }
    if (url.includes('/api/bookmarks/st_klein') && method === 'POST') {
      bookmarkPostCalled = true;
      return { status: 200, body: { ok: true, handle: 'st_klein', isBookmarked: true } };
    }
    if (url.includes('/api/bookmarks/st_klein') && method === 'DELETE') {
      return { status: 200, body: { ok: true, handle: 'st_klein', isBookmarked: false } };
    }
    if (url.includes('/api/profiles/st_klein/matches/plaza-fork-m1')) {
      return {
        status: 200,
        body: {
          author: {
            handle: 'st_klein',
            displayName: '克莱因大师',
            avatarUrl: '/__chaos_img/avatar.png',
            profileVisibility: 'public',
          },
          match: forkSourceMatch,
        },
      };
    }
    if (url.includes('/api/stats/global') && !url.includes('/teaser')) {
      return { status: 200, body: globalStatsWithAvatar };
    }
    return null;
  });

  // Seed 2 local matches so we can verify fork increments local count cleanly
  const { match: localM1, summary: localS1 } = buildMatchAndSummary({
    id: 'local-s22-1',
    title: '本地已有暗流局',
    playerCount: 8,
    winner: 'good',
    eventCount: 2,
  });

  await driver.resetOriginStorage({
    [SESSION_TOKEN_KEY]: 'tok_s22_social',
    [`${STORAGE_PREFIX}matchSummaries`]: { [localM1.id]: localS1 },
    [`${STORAGE_PREFIX}match:${localM1.id}`]: localM1,
    [`${STORAGE_PREFIX}preferences`]: {
      'mobile.seeded.v1': true,
      'mobile.cleanedPreviewSeeds.v1': true,
      'authSync.cachedUser.v1': user,
    },
  });

  await driver.navigate(driver.appUrl({ screen: 'plaza' }));
  await driver.waitForTestId('plaza-avatar-st_klein', { timeoutMs: 8000 });
  await driver.waitForTestId('plaza-bookmark-st_klein', { timeoutMs: 4000 });

  // Verify real UserAvatar loaded inside Plaza
  await driver.waitFor(
    `(() => {
      const av = document.querySelector('[data-testid="plaza-avatar-st_klein"]');
      const img = av ? av.querySelector('img') : null;
      return Boolean(img && img.complete && img.naturalWidth > 0);
    })()`,
    { timeoutMs: 5000, label: 'Plaza UserAvatar image loaded' },
  );

  // Toggle bookmark ON for st_klein
  await driver.clickTestId('plaza-bookmark-st_klein', { useDomClick: true });
  await driver.waitFor(
    `(() => {
      const btn = document.querySelector('[data-testid="plaza-bookmark-st_klein"]');
      const label = btn?.getAttribute('aria-label') || '';
      const chip = document.querySelector('[data-testid="plaza-filter-bookmarked"]')?.innerText || '';
      return label.includes('取消收藏') || chip.includes('1');
    })()`,
    { timeoutMs: 4000, label: 'plaza bookmark toggled ON' },
  );
  assert(bookmarkPostCalled, 'Expected POST /api/bookmarks/st_klein to be called');

  // Expand st_klein storyteller card to reveal plaza-fork-match-btn
  const firstSpineId = await driver.eval(
    `document.querySelector('[data-testid^="plaza-storyteller-spine-"]')?.getAttribute('data-testid') || null`,
  );
  assert(firstSpineId, 'Missing storyteller spine button in Plaza');
  await driver.clickTestId(firstSpineId, { useDomClick: true });
  await driver.waitForTestId('plaza-fork-match-btn', { timeoutMs: 4000 });
  await delay(180);

  await driver.saveScreenshot('16-plaza-avatars-bookmarks.png');
  await driver.assertHealthyViewport('S22-plaza-avatars-bookmarks');

  // Fork match into local folio -> verify feedback banner & local match count grows from 1 -> 2
  const localCountBefore = await driver.eval(`(() => {
    const raw = localStorage.getItem(${JSON.stringify(`${STORAGE_PREFIX}matchSummaries`)});
    return raw ? Object.keys(JSON.parse(raw)).length : 0;
  })()`);
  await driver.clickTestId('plaza-fork-match-btn', { useDomClick: true });
  await driver.waitForTestId('plaza-fork-feedback-banner', { timeoutMs: 6000 });
  const localCountAfter = await driver.eval(`(() => {
    const raw = localStorage.getItem(${JSON.stringify(`${STORAGE_PREFIX}matchSummaries`)});
    return raw ? Object.keys(JSON.parse(raw)).length : 0;
  })()`);
  assert(
    localCountAfter === localCountBefore + 1,
    `Expected forking public match to add 1 local copy (before=${localCountBefore}, after=${localCountAfter})`,
  );

  // Switch to Stats -> verify stats-optin-toggle & tap script row to open stats-detail-modal
  await driver.clickTestId('tab-leaderboard');
  await driver.waitForTestId('stats-list-scripts', { timeoutMs: 8000 });
  await driver.waitForTestId('stats-optin-toggle', { timeoutMs: 4000 });

  const firstScriptRowId = await driver.eval(
    `document.querySelector('[data-testid^="stats-script-row-"]')?.getAttribute('data-testid') || null`,
  );
  assert(firstScriptRowId, 'Missing stats-script-row-* in global stats leaderboard');
  await driver.clickTestId(firstScriptRowId, { useDomClick: true });
  await driver.waitForModalSettled('stats-detail-modal');
  await driver.waitForTestId('stats-detail-close', { timeoutMs: 3000 });
  const detailText = await driver.getTextByTestId('stats-detail-modal');
  assert(
    detailText && detailText.includes('暗流涌动') && detailText.includes('80'),
    `Expected stats-detail-modal to show script breakdown, got "${(detailText || '').slice(0, 160)}"`,
  );

  await driver.saveScreenshot('17-stats-drilldown.png');
  await driver.assertHealthyViewport('S22-stats-drilldown');

  await driver.clickTestId('stats-detail-close');
  await driver.waitForTestIdGone('stats-detail-modal', { timeoutMs: 3000 });
  await driver.assertHealthyViewport('S22-stats-drilldown-closed');
}

/* -------------------------------------------------------------------------- */
/* Main Runner                                                                */
/* -------------------------------------------------------------------------- */

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const browserPath = findBrowserExecutable(opts.browser);
  fs.mkdirSync(opts.outDir, { recursive: true });

  const { server, origin } = await startStaticServer(opts.distDir);
  let browser = null;
  let cdp = null;

  const scenarios = [
    ['01 Intro curtain dismissal & reduced-motion', scenario01IntroCurtainAndReducedMotion],
    ['02 10x rapid bottom-tab hammer & activeTab new', scenario02RapidBottomTabHammer],
    ['03 100-match local stats 4-way interrupt + warm cache + 58.0%/42.0%', scenario03LocalStats100MidLoadInterruptAndAccuracy],
    ['04 Global stats HTTP 500 recovery & cached all pill', scenario04GlobalStats500Recovery],
    ['05 Plaza debounced search + 65-item pagination + open interrupt', scenario05PlazaSearchPaginationAndInterrupt],
    ['06 Login -> Logout -> Re-login cache isolation', scenario06LoginLogoutReloginIsolation],
    ['07 Offline / HTTP 500 cold-start retains logged-in offline state', scenario07OfflineAnd500ColdStartRetention],
    ['08 Modal guardrails: 1-tap close, dirty discard, busy cancel', scenario08ModalGuardrails],
    ['09 18-player editor rapid toggles + double-tap dedup + multi-undo', scenario09Editor18pRapidTogglesDedupAndUndo],
    ['10 120-event replay rapid stepping & windowed log rendering', scenario10Replay120eRapidSteppingAndWindowing],
    ['11 100-match backup export non-freeze check', scenario11Backup100MatchesNonFreeze],
    ['12 Deep-link share open interrupted by tab switch', scenario12DeepLinkShareInterruptedByTabSwitch],
    ['13 Profile sync stuck recovery + Settings persistence (beta.9 A)', scenario13ProfileSyncStuckRecoveryAndSettings],
    ['14 Public Plaza storyteller rows have zero Roman numerals (beta.9 B)', scenario14PlazaZeroRomanNumerals],
    ['15 Background stats preload renders 大榜 immediately (beta.9 C)', scenario15StatsBackgroundPreloadInstantOpen],
    ['16 Linear timeline + historical +补录 + edit modal + drag reorder (beta.9 D)', scenario16LinearTimelineBackfillEditAndDrag],
    ['17 Web-parity QuickLogModal + PlayerRecordModal free actions (beta.9 E)', scenario17WebParityQuickLogAndPlayerRecordModals],
    ['18 Intro 1000ms + instant tap-anywhere fast-forward <200ms (beta.10)', scenario18Intro1000msAndInstantTapFastForward],
    ['19 Insert Image replaces 说书人 + COS upload + LogDragList/Replay/Lightbox (beta.10)', scenario19EditorInsertImageAndLightbox],
    ['20 Profile UserAvatar + ProfileEditModal + grouped Settings + CloudTrash restore (beta.10)', scenario20ProfileEditAvatarSettingsAndTrash],
    ['21 Home 25-match search/filters + MatchInfoShareModal title/visibility/passcode share (beta.10)', scenario21HomeSearchFilter25AndMatchInfoShare],
    ['22 Plaza UserAvatar + bookmark + fork copy + Stats drilldown modal (beta.10)', scenario22PlazaAvatarsBookmarksForkAndStatsDrilldown],
  ];

  const results = [];
  let failedCount = 0;

  try {
    browser = await launchBrowser(browserPath);
    cdp = new CdpSession(browser.pageWsUrl);
    await cdp.connect();

    const driver = new ChaosDriver(cdp, origin, opts.outDir);
    await driver.init();

    console.log(`[chaos-e2e] Serving ${opts.distDir} at ${origin}`);
    console.log(`[chaos-e2e] Browser: ${browserPath}`);
    console.log(`[chaos-e2e] Screenshots: ${opts.outDir}`);

    for (const [name, fn] of scenarios) {
      driver.clearErrors();
      const t0 = performance.now();
      try {
        await fn(driver);
        const ms = Math.round(performance.now() - t0);
        results.push({ name, status: 'PASS', ms });
        console.log(`  PASS  ${name} (${ms}ms)`);
      } catch (err) {
        failedCount += 1;
        const ms = Math.round(performance.now() - t0);
        const message = err instanceof Error ? err.message : String(err);
        results.push({ name, status: 'FAIL', ms, message });
        console.error(`  FAIL  ${name} (${ms}ms)\n        ${message}`);
      }
    }
  } finally {
    if (cdp) {
      try {
        await Promise.race([cdp.send('Browser.close'), delay(500)]);
      } catch {
        // ignore
      }
      cdp.close();
    }
    if (browser?.proc) {
      try {
        browser.proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      if (process.platform === 'win32' && browser.proc.pid) {
        try {
          spawnSync('taskkill', ['/PID', String(browser.proc.pid), '/T', '/F'], {
            stdio: 'ignore',
            windowsHide: true,
          });
        } catch {
          // ignore
        }
      }
    }
    if (browser?.userDataDir) {
      for (let retry = 0; retry < 5; retry += 1) {
        try {
          fs.rmSync(browser.userDataDir, { recursive: true, force: true });
          break;
        } catch {
          await delay(120);
        }
      }
    }
    await new Promise((resolve) => server.close(() => resolve()));
  }

  const passed = results.length - failedCount;
  console.log(`\n[chaos-e2e] Summary: ${passed}/${scenarios.length} passed, ${failedCount} failed`);
  if (failedCount > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[chaos-e2e] Fatal error:', err);
  process.exitCode = 1;
});
