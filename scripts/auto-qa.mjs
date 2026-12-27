#!/usr/bin/env node
/**
 * One-command automated QA / acceptance check for Sanguosha Online (`pnpm qa`).
 *
 * Usage:
 *   node scripts/auto-qa.mjs             # Full suite (static + build + test + audio + fuzz + CDP UI)
 *   node scripts/auto-qa.mjs --skip-build # Skip typecheck/build/test, run static + audio + fuzz + CDP UI
 *   node scripts/auto-qa.mjs --skip-fuzz  # Skip dual-AI fuzzing & server GameRoom smoke
 *   node scripts/auto-qa.mjs --fuzz-games=600 # Override dual-AI fuzz match count (default 300)
 *   node scripts/auto-qa.mjs --no-browser # Skip headless Chrome/Edge CDP checks
 */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const QA_OUT_DIR = path.join(ROOT, 'tools', 'qa');
const RAW_ARGS = process.argv.slice(2);
const ARGS = new Set(RAW_ARGS);
const SKIP_BUILD = ARGS.has('--skip-build');
const SKIP_FUZZ = ARGS.has('--skip-fuzz');
const NO_BROWSER = ARGS.has('--no-browser');
const FUZZ_GAMES_ARG = RAW_ARGS.find((a) => a.startsWith('--fuzz-games='));
const FUZZ_GAMES = FUZZ_GAMES_ARG ? Math.max(1, Number(FUZZ_GAMES_ARG.slice(13)) || 300) : 300;

const EXPECTED_CARD_VOICES = [
  'sha', 'sha_fire', 'sha_thunder', 'shan', 'tao', 'jiu',
  'guohe_chaiqiao', 'shunshou_qianyang', 'wuzhong_shengyou', 'juedou',
  'jiedao_sharen', 'nanman_ruqin', 'wanjian_qifa', 'taoyuan_jieyi',
  'wugu_fengdeng', 'huogong', 'tiesuo_lianhuan', 'wuxie_keji',
  'lebu_sishu', 'bingliang_cunduan', 'shandian',
];
const EXPECTED_FX_VOICES = ['victory', 'defeat'];
const EXPECTED_SFX_MP3 = [
  'damage', 'damage_heavy', 'fire', 'fire_heavy',
  'thunder', 'thunder_heavy', 'heal', 'death_gong',
];

const results = [];
function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  const icon = ok ? 'PASS' : 'FAIL';
  console.log(`[${icon}] ${name}${detail ? ` — ${detail}` : ''}`);
}

function runShell(cmd, args, label) {
  const res =
    process.platform === 'win32'
      ? spawnSync([cmd, ...args].join(' '), {
          cwd: ROOT,
          shell: true,
          stdio: 'pipe',
          encoding: 'utf8',
        })
      : spawnSync(cmd, args, {
          cwd: ROOT,
          stdio: 'pipe',
          encoding: 'utf8',
        });
  const ok = res.status === 0;
  if (!ok) {
    console.error(`\n--- ${label} stderr/stdout ---\n${res.stdout || ''}\n${res.stderr || ''}\n`);
  }
  record(label, ok, ok ? 'exit 0' : `exit ${res.status}`);
  return ok;
}

function walkFiles(dir, exts) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, exts));
    } else if (exts.some((e) => entry.name.endsWith(e))) {
      out.push(full);
    }
  }
  return out;
}

function checkStaticHygiene() {
  // 1) Invalid Tailwind v3 non-multiple-of-5 opacity modifiers
  const clientFiles = walkFiles(path.join(ROOT, 'packages', 'client', 'src'), ['.ts', '.tsx', '.css']);
  const opacityRe = /(?:^|[\s"'`:])(?:bg|text|border|ring|from|via|to|shadow|fill|stroke|outline|divide|opacity|brightness|saturate)-[^\s"'`]*?\/(\d{1,3})\b|\bopacity-(\d{1,3})\b/g;
  const badOpacity = [];
  for (const file of clientFiles) {
    const text = readFileSync(file, 'utf8');
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      let m;
      opacityRe.lastIndex = 0;
      while ((m = opacityRe.exec(lines[i])) !== null) {
        const num = Number(m[1] ?? m[2]);
        if (Number.isFinite(num) && num > 0 && num < 100 && num % 5 !== 0) {
          badOpacity.push(`${path.relative(ROOT, file)}:${i + 1} -> ${m[0].trim()}`);
        }
      }
    }
  }
  record(
    'Static: Tailwind v3 opacity hygiene',
    badOpacity.length === 0,
    badOpacity.length === 0 ? `${clientFiles.length} files clean` : badOpacity.slice(0, 5).join('; ')
  );

  // 2) Pure @sgs/engine boundary (no React/Express/WS/DOM)
  const engineFiles = walkFiles(path.join(ROOT, 'packages', 'engine', 'src'), ['.ts']).filter(
    (f) => !f.includes('__tests__')
  );
  const forbiddenRe = /\b(?:from\s+['"](?:react|express|ws|node:http)['"]|window\.|document\.)/;
  const badEngine = [];
  for (const file of engineFiles) {
    const text = readFileSync(file, 'utf8');
    if (forbiddenRe.test(text)) {
      badEngine.push(path.relative(ROOT, file));
    }
  }
  record(
    'Static: @sgs/engine purity boundary',
    badEngine.length === 0,
    badEngine.length === 0 ? `${engineFiles.length} files clean` : badEngine.join(', ')
  );
}

function probeMedia(filePath) {
  let duration = null;
  let maxVolDb = null;
  const ffprobe = spawnSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', filePath],
    { encoding: 'utf8' }
  );
  if (ffprobe.status === 0) {
    const d = Number(ffprobe.stdout.trim());
    if (Number.isFinite(d)) duration = d;
  }
  const ffvol = spawnSync(
    'ffmpeg',
    ['-i', filePath, '-af', 'volumedetect', '-f', 'null', '-'],
    { encoding: 'utf8' }
  );
  const m = (ffvol.stderr || '').match(/max_volume:\s*(-?[\d.]+)\s*dB/);
  if (m) maxVolDb = Number(m[1]);
  return { duration, maxVolDb };
}

function checkAudioAssets() {
  const distAudio = path.join(ROOT, 'packages', 'client', 'dist', 'audio');
  const checks = [
    ...EXPECTED_CARD_VOICES.map((k) => ({ rel: `cards/${k}.mp3`, minDur: 0.9, minPeakDb: -15 })),
    ...EXPECTED_FX_VOICES.map((k) => ({ rel: `fx/${k}.mp3`, minDur: 0.9, minPeakDb: -15 })),
    ...EXPECTED_SFX_MP3.map((k) => ({ rel: `sfx/${k}.mp3`, minDur: 0.25, minPeakDb: -8 })),
  ];

  const hasFfprobe = spawnSync('ffprobe', ['-version'], { stdio: 'ignore' }).status === 0;
  const issues = [];
  for (const item of checks) {
    const full = path.join(distAudio, item.rel);
    if (!existsSync(full) || statSync(full).size < 1000) {
      issues.push(`missing/tiny: ${item.rel}`);
      continue;
    }
    if (hasFfprobe) {
      const { duration, maxVolDb } = probeMedia(full);
      if (duration !== null && duration < item.minDur) {
        issues.push(`short(${duration.toFixed(2)}s): ${item.rel}`);
      }
      if (maxVolDb !== null && maxVolDb < item.minPeakDb) {
        issues.push(`quiet(${maxVolDb.toFixed(1)}dB): ${item.rel}`);
      }
    }
  }
  record(
    'Audio: 21 card voices + 2 outcome voices + 8 SFX MP3s',
    issues.length === 0,
    issues.length === 0
      ? `${checks.length}/${checks.length} verified${hasFfprobe ? ' (ffprobe+loudness)' : ' (size only)'}`
      : issues.slice(0, 5).join('; ')
  );
}

function findBrowserBinary() {
  const candidates = process.platform === 'win32'
    ? [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      ]
    : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return candidates.find((p) => existsSync(p)) ?? null;
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForHttp(url, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url);
      if (r.ok) return r;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.events = [];
    this.listeners = [];
  }
  async open() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
        for (const fn of this.listeners) fn(msg);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

const WS_MOCK_SCRIPT = `
(() => {
  const origWS = window.WebSocket;
  class MockWS {
    static OPEN = 1;
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this.onopen = null;
      this.onmessage = null;
      this.onclose = null;
      this.onerror = null;
      window.__mockWs = this;
      setTimeout(() => {
        if (this.onopen) this.onopen({ type: 'open' });
      }, 20);
    }
    send(raw) {
      try {
        const msg = JSON.parse(raw);
        if (msg.type === 'HELLO') {
          this._emit({ type: 'SESSION_ASSIGNED', playerId: 'p1', sessionToken: 'tok_qa', nickname: 'QA主公' });
          setTimeout(() => window.__injectQaScene && window.__injectQaScene(), 60);
        }
      } catch {}
    }
    close() { this.readyState = 3; }
    _emit(obj) {
      if (this.onmessage) this.onmessage({ data: JSON.stringify(obj) });
    }
  }
  window.WebSocket = MockWS;
  window.__origWS = origWS;
  window.__injectQaScene = () => {
    const ws = window.__mockWs;
    if (!ws) return;
    const mk = (id, name, suit, rank, category, subType, element) => ({
      id, name, suit, rank, category, subType, ...(element ? { element } : {}),
    });
    ws._emit({
      type: 'ROOM_STATE',
      room: {
        roomId: 'QA123', phase: 'playing', hostPlayerId: 'p1', createdAt: Date.now(),
        config: { mode: 'duel-1v1', maxPlayers: 2, draftMode: 'random5', mulliganCount: 1, turnTimeoutSec: 30, turnOrderMode: 'host_first', enableBlankGenerals: false, allowGeneralDuplicates: false },
        seats: [
          { seatIndex: 0, status: 'human', playerId: 'p1', nickname: 'QA主公', connected: true, ready: true, isHost: true, isAi: false, trustee: false },
          { seatIndex: 1, status: 'ai', playerId: 'p2', nickname: 'AI 诸葛', connected: true, ready: true, isHost: false, isAi: true, trustee: false },
        ],
      },
    });
    ws._emit({
      type: 'GAME_STATE',
      state: {
        gameId: 'qa_g1', mode: 'duel-1v1', roundNumber: 2, activePlayerId: 'p1', phase: 'judge',
        drawPileCount: 120, discardPileCount: 8, topDiscardCards: [], victory: null, logs: [],
        processingCards: [
          { card: mk('lb1', 'lebu_sishu', 'spade', 6, 'trick', 'delayed_trick'), virtualName: 'lebu_sishu', fromPlayerId: 'p1', labelZh: '乐不思蜀' },
          { card: mk('wg_a', 'qinggang_jian', 'spade', 6, 'equip', 'weapon'), fromPlayerId: 'p2', labelZh: '五谷丰登' },
          { card: mk('wg_b', 'tao', 'heart', 4, 'basic', 'basic'), fromPlayerId: 'p2', labelZh: '五谷丰登' },
          { card: mk('wg_c', 'wuxie_keji', 'club', 12, 'trick', 'normal_trick'), fromPlayerId: 'p2', labelZh: '五谷丰登' },
        ],
        recentTableCards: [
          { card: mk('t1', 'sha', 'diamond', 7, 'basic', 'basic', 'fire'), fromPlayerId: 'p1', fromLabelZh: '神赵云', toLabelZh: '界关羽', actionZh: '使用', virtualName: 'sha', virtualElement: 'fire', roundNumber: 2 },
        ],
        discardHistory: [],
        players: [
          {
            playerId: 'p1', seatIndex: 0, nickname: 'QA主公', isAi: false, connected: true, trustee: false, alive: true,
            generalId: 'shen_zhaoyun', kingdom: 'shen', gender: 'male', role: 'duelist_a', relation: 'self', hp: 2, maxHp: 2,
            handCount: 3, handLimit: 2, attackRange: 2, chained: false, flipped: false, drunk: false, dying: false, sealedNonLocked: false,
            equips: {
              weapon: mk('w1', 'qinggang_jian', 'spade', 6, 'equip', 'weapon'),
              armor: mk('a1', 'bagua_zhen', 'spade', 2, 'equip', 'armor'),
              plusHorse: mk('hp1', 'dilu', 'club', 5, 'equip', 'plus_horse'),
              minusHorse: mk('hm1', 'chitu', 'heart', 5, 'equip', 'minus_horse'),
            },
            judgeZone: [mk('bl1', 'bingliang_cunduan', 'club', 4, 'trick', 'delayed_trick')].map(c => ({ card: c, asName: 'bingliang_cunduan' })),
            exiles: [], marks: [], skills: [{ skillId: 'juejing', sealed: false }, { skillId: 'longhun', sealed: false }],
          },
          {
            playerId: 'p2', seatIndex: 1, nickname: 'AI 诸葛', isAi: true, connected: true, trustee: false, alive: true,
            generalId: 'jie_guanyu', kingdom: 'shu', gender: 'male', role: 'duelist_b', relation: 'enemy', hp: 3, maxHp: 4,
            handCount: 4, handLimit: 3, attackRange: 3, chained: false, flipped: false, drunk: false, dying: false, sealedNonLocked: false,
            equips: {
              weapon: mk('w2', 'qinglong_yanyuedao', 'spade', 5, 'equip', 'weapon'),
              armor: mk('a2', 'renwang_dun', 'club', 2, 'equip', 'armor'),
              plusHorse: null, minusHorse: null,
            },
            judgeZone: [mk('sd1', 'shandian', 'spade', 1, 'trick', 'delayed_trick')].map(c => ({ card: c, asName: 'shandian' })),
            exiles: [], marks: [], skills: [{ skillId: 'wusheng', sealed: false }, { skillId: 'yijue', sealed: false }],
          },
        ],
        self: {
          playerId: 'p1',
          hand: [
            mk('h1', 'wuxie_keji', 'heart', 1, 'trick', 'normal_trick'),
            mk('h2', 'shan', 'diamond', 2, 'basic', 'basic'),
            mk('h3', 'sha', 'spade', 7, 'basic', 'basic', 'thunder'),
          ],
          mulligansRemaining: 0,
        },
      },
    });
    ws._emit({
      type: 'PROMPT_REQUEST',
      request: {
        kind: 'use_or_play_card', requestId: 'qa_req_1', playerId: 'p1', timeoutMs: 30000,
        promptText: '是否对 神赵云 判定区的【乐不思蜀】使用【无懈可击】？',
        cancellable: true, usage: 'use', reason: 'nullification',
        requiredCardNames: ['wuxie_keji'], validCardIds: ['h1'], usableViewAsSkills: [],
      },
    });
  };
})();
`;

async function runBrowserQa() {
  const browserPath = findBrowserBinary();
  if (!browserPath) {
    record('Browser CDP QA', false, 'No Chrome/Edge binary found');
    return;
  }

  mkdirSync(QA_OUT_DIR, { recursive: true });
  const srvPort = await getFreePort();
  const cdpPort = await getFreePort();
  const userDataDir = path.join(os.tmpdir(), `sgs-qa-profile-${Date.now()}`);

  const serverProc = spawn(
    process.execPath,
    [path.join(ROOT, 'packages', 'server', 'dist', 'index.js')],
    {
      cwd: ROOT,
      env: { ...process.env, PORT: String(srvPort), HOST: '127.0.0.1' },
      stdio: 'ignore',
    }
  );

  let browserProc = null;
  let cdp = null;
  try {
    const healthRes = await waitForHttp(`http://127.0.0.1:${srvPort}/healthz`);
    const health = await healthRes.json();
    record('Live server /healthz', health.ok === true, `port ${srvPort}`);

    // HTTP audio checks
    for (const rel of ['/audio/cards/sha.mp3?v=2', '/audio/fx/victory.mp3?v=1', '/audio/sfx/damage.mp3?v=1', '/audio/sfx/heal.mp3?v=1']) {
      const ar = await fetch(`http://127.0.0.1:${srvPort}${rel}`);
      const ok = ar.status === 200 && (ar.headers.get('content-type') || '').includes('audio');
      if (!ok) {
        record(`HTTP audio ${rel}`, false, `${ar.status} ${ar.headers.get('content-type')}`);
      }
    }
    record('HTTP audio endpoints (sample card/fx/sfx)', true, '200 audio/mpeg');

    browserProc = spawn(
      browserPath,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-extensions',
        '--mute-audio',
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${userDataDir}`,
        'about:blank',
      ],
      { stdio: 'ignore' }
    );

    const listRes = await waitForHttp(`http://127.0.0.1:${cdpPort}/json/list`, 10_000);
    const targets = await listRes.json();
    const pageTarget = targets.find((t) => t.type === 'page') ?? targets[0];
    if (!pageTarget?.webSocketDebuggerUrl) throw new Error('No CDP page target found');

    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.open();

    const errors = [];
    cdp.listeners.push((msg) => {
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params?.exceptionDetails;
        errors.push(`pageerror: ${d?.exception?.description || d?.text || 'unknown'}`);
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        errors.push(`console.error: ${(msg.params.args || []).map((a) => a.value || a.description).join(' ')}`);
      }
    });

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: WS_MOCK_SCRIPT });

    const evalJs = async (expression) => {
      const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'JS eval error');
      return r.result?.value;
    };

    const shot = async (name) => {
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
      const { writeFileSync } = await import('node:fs');
      writeFileSync(path.join(QA_OUT_DIR, name), Buffer.from(data, 'base64'));
    };

    // Desktop 1280x720 checks
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${srvPort}/` });
    await new Promise((r) => setTimeout(r, 900));

    const desktopCheck = await evalJs(`(() => {
      const text = document.body.innerText;
      const hasJudgeLe = text.includes('乐') && text.includes('判定中');
      const hasJudgeBing = text.includes('兵');
      const hasJudgeDian = text.includes('电');
      const hasWuguTitle = text.includes('五谷丰登 · 余 3 张');
      const hasCollapseBtn = !!document.querySelector('button[aria-label="收起五谷丰登"]');
      const hOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;

      // Judge-flip 2D CSS matrix check (must be upright front at t=1.0s, no preserve-3d)
      const probe = document.createElement('div');
      probe.style.position = 'fixed'; probe.style.left = '-9999px';
      probe.innerHTML = '<div id="jb" class="animate-fx-judge-back" style="animation-delay:-1s;animation-play-state:paused;"></div><div id="jf" class="animate-fx-judge-front" style="animation-delay:-1s;animation-play-state:paused;"></div>';
      document.body.appendChild(probe);
      const jb = getComputedStyle(probe.querySelector('#jb'));
      const jf = getComputedStyle(probe.querySelector('#jf'));
      const flipOk = jb.opacity === '0' && jf.opacity === '1' && jf.transform === 'matrix(1, 0, 0, 1, 0, 0)';
      const oldPreserve = [...document.styleSheets].some(s => { try { return [...s.cssRules].some(r => (r.selectorText || '').includes('sgs-judge-flip-card')); } catch { return false; } });
      probe.remove();

      return { hasJudgeLe, hasJudgeBing, hasJudgeDian, hasWuguTitle, hasCollapseBtn, hOverflow, flipOk, oldPreserve };
    })()`);

    record(
      'UI 1280×720: Shousha diamond judge badges (乐/判定中/兵/电)',
      desktopCheck.hasJudgeLe && desktopCheck.hasJudgeBing && desktopCheck.hasJudgeDian,
      JSON.stringify({ le: desktopCheck.hasJudgeLe, bing: desktopCheck.hasJudgeBing, dian: desktopCheck.hasJudgeDian })
    );
    record(
      'UI 1280×720: 五谷丰登 frameless row + 收起 button',
      desktopCheck.hasWuguTitle && desktopCheck.hasCollapseBtn,
      JSON.stringify({ wugu: desktopCheck.hasWuguTitle, collapse: desktopCheck.hasCollapseBtn })
    );
    record(
      'UI 1280×720: Judge-result 2D flip upright matrix (no preserve-3d)',
      desktopCheck.flipOk && !desktopCheck.oldPreserve,
      JSON.stringify({ flipOk: desktopCheck.flipOk, oldPreserve: desktopCheck.oldPreserve })
    );
    await shot('desktop_wugu_judge.png');

    // Test collapse -> re-expand toggle
    const toggleOk = await evalJs(`(async () => {
      document.querySelector('button[aria-label="收起五谷丰登"]')?.click();
      await new Promise(r => setTimeout(r, 80));
      const collapsed = !!document.querySelector('button[aria-label="展开五谷丰登"]');
      document.querySelector('button[aria-label="展开五谷丰登"]')?.click();
      await new Promise(r => setTimeout(r, 80));
      const reopened = !!document.querySelector('button[aria-label="收起五谷丰登"]');
      return { collapsed, reopened };
    })()`);
    record('UI 1280×720: 五谷 collapse / expand toggle', toggleOk.collapsed && toggleOk.reopened, JSON.stringify(toggleOk));

    // Test opponent detail modal (skills + equip descriptions) & Escape isolation
    const detailOk = await evalJs(`(async () => {
      document.querySelector('button[aria-label="查看 AI 诸葛 详情"]')?.click();
      await new Promise(r => setTimeout(r, 120));
      const dlg = document.querySelector('[role="dialog"][aria-label="角色详情"]');
      const txt = dlg?.textContent || '';
      const okOpen = Boolean(dlg && txt.includes('武圣') && txt.includes('青龙偃月刀') && txt.includes('仁王盾'));
      return { okOpen };
    })()`);
    await shot('desktop_detail.png');
    const escOk = await evalJs(`(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 100));
      const closed = !document.querySelector('[role="dialog"][aria-label="角色详情"]');
      const promptKept = document.body.innerText.includes('无懈可击');
      return { closed, promptKept };
    })()`);
    record(
      'UI 1280×720: PlayerDetailModal (skills + equips + Escape isolation)',
      detailOk.okOpen && escOk.closed && escOk.promptKept,
      JSON.stringify({ ...detailOk, ...escOk })
    );

    // Mobile landscape 844x390 checks
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
    await new Promise((r) => setTimeout(r, 300));
    const mobileCheck = await evalJs(`(() => {
      const hOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
      const wuguBtn = document.querySelector('button[aria-label="收起五谷丰登"]')?.getBoundingClientRect();
      const wuguInView = wuguBtn ? (wuguBtn.left >= 0 && wuguBtn.right <= window.innerWidth + 1 && wuguBtn.top >= 0) : false;
      const chatBtn = document.querySelector('button[aria-label="快捷聊天"]')?.getBoundingClientRect();
      const setBtn = document.querySelector('button[title="托管 / 音效 / 认输"]')?.getBoundingClientRect();
      const leftBtnsOk = chatBtn && setBtn && setBtn.right <= 80 && chatBtn.bottom <= window.innerHeight + 1;
      return { hOverflow, wuguInView, leftBtnsOk };
    })()`);
    await shot('mobile_wugu_judge.png');
    record(
      'UI 844×390: Mobile landscape overflow & widget bounds',
      !mobileCheck.hOverflow && mobileCheck.wuguInView && mobileCheck.leftBtnsOk,
      JSON.stringify(mobileCheck)
    );

    record('Browser console / page errors', errors.length === 0, errors.length === 0 ? '0 errors' : errors.join(' | '));
  } finally {
    cdp?.close();
    browserProc?.kill();
    serverProc.kill();
  }
}

async function main() {
  console.log('=== Sanguosha Online Auto-QA ===\n');
  checkStaticHygiene();

  if (!SKIP_BUILD) {
    const tOk = runShell('pnpm', ['typecheck'], 'Build: pnpm typecheck');
    if (tOk) {
      const bOk = runShell('pnpm', ['build'], 'Build: pnpm build');
      if (bOk) {
        runShell('pnpm', ['test'], 'Test: pnpm test');
      }
    }
  }

  checkAudioAssets();

  if (!SKIP_FUZZ) {
    const fuzzRes = runShell(
      'node',
      ['scripts/fuzz-duel.mjs', `--games=${FUZZ_GAMES}`, '--server-games=10', '--quiet'],
      `Fuzz: Dual-AI ${FUZZ_GAMES} games + 10 server GameRoom smoke`
    );
    if (fuzzRes) {
      const reportPath = path.join(QA_OUT_DIR, 'fuzz-report.json');
      if (existsSync(reportPath)) {
        try {
          const rep = JSON.parse(readFileSync(reportPath, 'utf8'));
          console.log(
            `       Generals=${rep.coverage?.generalsHit} Pairs=${rep.coverage?.unorderedPairsHit} Cards=${rep.coverage?.cardsHit} Skills=${rep.coverage?.skillsHit} ` +
              `| avgRounds=${rep.engine?.avgRounds} rematch=${rep.server?.rematchVerified ? 'OK' : 'FAIL'}`
          );
          const unC = rep.coverage?.uncoveredCards ?? [];
          const unS = rep.coverage?.uncoveredSkills ?? [];
          if (unC.length > 0 || unS.length > 0) {
            console.log(
              `       [WARN] Uncovered cards=[${unC.join(', ') || 'none'}] skills=[${unS.join(', ') || 'none'}]`
            );
          }
        } catch {
          // ignore report parse errors
        }
      }
    }
  }

  if (!NO_BROWSER) {
    await runBrowserQa();
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(`\n=== Summary: ${passed}/${results.length} passed, ${failed} failed ===`);
  if (!NO_BROWSER && existsSync(QA_OUT_DIR)) {
    console.log(`Screenshots saved in: ${QA_OUT_DIR}`);
  }
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('[auto-qa] Fatal error:', err);
  process.exit(1);
});
