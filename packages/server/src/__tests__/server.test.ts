import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import WebSocket from 'ws';
import type {
  C2SMessage,
  CardInstance,
  ChooseGeneralRequest,
  ClientGameState,
  CreateGameEngineFn,
  GameEngineHandle,
  InteractionRequest,
  InteractionResponse,
  PlayPhaseRequest,
  ResponseForRequest,
  S2CMessage,
  VictoryResult,
} from '@sgs/shared';
import { createGameEngine } from '@sgs/engine';
import { CustomAssetScanner } from '../assets/CustomAssetScanner.js';
import { RoomInteractionBridge } from '../bridge/RoomInteractionBridge.js';
import { SessionStore } from '../room/SessionStore.js';
import { createSgsServer } from '../server.js';

// ============================================================================
// Test Helpers
// ============================================================================

const SAMPLE_CARD_A: CardInstance = {
  id: 'c_p1_sha',
  name: 'sha',
  suit: 'spade',
  rank: 7,
  category: 'basic',
  subType: 'basic',
  element: 'normal',
};

const SAMPLE_CARD_B: CardInstance = {
  id: 'c_p2_shan',
  name: 'shan',
  suit: 'heart',
  rank: 2,
  category: 'basic',
  subType: 'basic',
};

class TestWsClient {
  readonly ws: WebSocket;
  readonly messages: S2CMessage[] = [];
  private readonly waiters: Array<{
    predicate: (msg: S2CMessage) => boolean;
    resolve: (msg: S2CMessage) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.on('message', (data) => {
      const msg = JSON.parse(data.toString('utf8')) as S2CMessage;
      this.messages.push(msg);

      for (let i = 0; i < this.waiters.length; i += 1) {
        const waiter = this.waiters[i];
        if (waiter.predicate(msg)) {
          this.waiters.splice(i, 1);
          clearTimeout(waiter.timer);
          waiter.resolve(msg);
          break;
        }
      }
    });
  }

  static connect(url: string): Promise<TestWsClient> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.once('open', () => resolve(new TestWsClient(ws)));
      ws.once('error', reject);
    });
  }

  send(msg: C2SMessage): void {
    this.ws.send(JSON.stringify(msg));
  }

  waitFor<T extends S2CMessage['type']>(
    type: T,
    extraPredicate?: (msg: Extract<S2CMessage, { type: T }>) => boolean,
    timeoutMs = 3000
  ): Promise<Extract<S2CMessage, { type: T }>> {
    const predicate = (msg: S2CMessage): msg is Extract<S2CMessage, { type: T }> =>
      msg.type === type &&
      (!extraPredicate || extraPredicate(msg as Extract<S2CMessage, { type: T }>));

    // Check buffered messages not yet consumed? Keep simple: check only future
    // messages OR use waitForNext after clearing / tracking cursor.
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.findIndex((w) => w.timer === timer);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(
          new Error(
            `Timed out waiting for WS message "${type}". Received so far: ${JSON.stringify(
              this.messages.map((m) => m.type)
            )}`
          )
        );
      }, timeoutMs);

      this.waiters.push({
        predicate,
        resolve: resolve as (msg: S2CMessage) => void,
        reject,
        timer,
      });
    });
  }

  async close(): Promise<void> {
    if (this.ws.readyState === WebSocket.CLOSED) return;
    await new Promise<void>((resolve) => {
      this.ws.once('close', () => resolve());
      this.ws.close();
    });
  }
}

/**
 * Deterministic mock engine conforming strictly to `CreateGameEngineFn`:
 * 1. Runs `choose_general` for each player (simultaneous Promise.all!).
 * 2. Publishes viewer-isolated hands (`SAMPLE_CARD_A` for seat 0, `SAMPLE_CARD_B` for seat 1).
 * 3. Asks seat 0 a `play_phase` prompt (validating action/card).
 * 4. Finishes with victory for seat 0 (or surrender victory if surrendered).
 */
function createMockEngineFactory(): CreateGameEngineFn {
  return (config, port, callbacks): GameEngineHandle => {
    const controller = new AbortController();
    const chosenGenerals = new Map<string, 'jie_xusheng' | 'mou_huangzhong'>();
    let roundNumber = 0;
    let victory: VictoryResult | null = null;
    let surrenderResolve: ((res: VictoryResult) => void) | null = null;

    const projectState = (viewerId: string): ClientGameState => {
      const seat0Id = config.players[0]?.playerId ?? '';
      const selfHand = viewerId === seat0Id ? [SAMPLE_CARD_A] : [SAMPLE_CARD_B];

      return {
        gameId: config.gameId,
        mode: config.roomConfig.mode,
        roundNumber,
        activePlayerId: seat0Id,
        phase: 'play',
        drawPileCount: 150,
        discardPileCount: 0,
        topDiscardCards: [],
        discardHistory: [],
        processingCards: [],
        players: config.players.map((p) => ({
          playerId: p.playerId,
          seatIndex: p.seatIndex,
          nickname: p.nickname,
          isAi: p.isAi,
          connected: true,
          trustee: false,
          alive: true,
          generalId: chosenGenerals.get(p.playerId) ?? null,
          kingdom: chosenGenerals.has(p.playerId) ? 'wu' : null,
          gender: 'male',
          relation: p.playerId === viewerId ? 'self' : 'enemy',
          hp: 4,
          maxHp: 4,
          handCount: 1,
          handLimit: 4,
          chained: false,
          flipped: false,
          drunk: false,
          dying: false,
          equips: { weapon: null, armor: null, plusHorse: null, minusHorse: null },
          judgeZone: [],
          exiles: [],
          marks: [],
          skills: [],
          sealedNonLocked: false,
          attackRange: 1,
        })),
        self: {
          playerId: viewerId,
          hand: selfHand,
          mulligansRemaining: config.roomConfig.mulliganCount,
        },
        logs: [],
        victory,
      };
    };

    const validateResponse = (
      _playerId: string,
      request: InteractionRequest,
      response: InteractionResponse
    ) => {
      if (request.kind === 'choose_general' && response.kind === 'choose_general') {
        const ok = request.candidateGeneralIds.includes(response.generalId);
        return ok
          ? { valid: true }
          : { valid: false, code: 'INVALID_GENERAL', message: '候选池中不含该武将' };
      }
      if (request.kind === 'play_phase' && response.kind === 'play_phase') {
        if (response.action === 'end_phase') return { valid: true };
        if (
          response.action === 'use_card' &&
          response.cardId === SAMPLE_CARD_A.id
        ) {
          return { valid: true };
        }
        return {
          valid: false,
          code: 'ILLEGAL_CARD',
          message: '所选卡牌不可使用',
        };
      }
      return { valid: false, code: 'UNSUPPORTED', message: '不支持的响应' };
    };

    const computeAiResponse = <R extends InteractionRequest>(
      _playerId: string,
      request: R
    ): ResponseForRequest<R> => {
      if (request.kind === 'choose_general') {
        return {
          kind: 'choose_general',
          requestId: request.requestId,
          generalId: request.candidateGeneralIds[0] ?? 'jie_xusheng',
        } as ResponseForRequest<R>;
      }
      if (request.kind === 'play_phase') {
        return {
          kind: 'play_phase',
          requestId: request.requestId,
          action: 'end_phase',
        } as ResponseForRequest<R>;
      }
      throw new Error(`Unexpected prompt kind in mock AI: ${request.kind}`);
    };

    return {
      gameId: config.gameId,
      projectState,
      validateResponse,
      computeAiResponse,
      abort(reason?: string) {
        controller.abort(new Error(reason ?? 'aborted'));
      },
      surrender(playerId: string) {
        const winner = config.players.find((p) => p.playerId !== playerId);
        const res: VictoryResult = {
          winnerPlayerIds: winner ? [winner.playerId] : [],
          winnerLabelZh: `${winner?.nickname ?? '对手'} 获胜`,
          reasonZh: '投降认输',
          rounds: Math.max(1, roundNumber),
          durationMs: 100,
        };
        victory = res;
        controller.abort(new Error('surrendered'));
        surrenderResolve?.(res);
      },
      start(): Promise<VictoryResult> {
        const matchPromise = (async (): Promise<VictoryResult> => {
          callbacks.onStateChange(projectState);

          // Step 1: Parallel general draft across all players
          await Promise.all(
            config.players.map(async (player, idx) => {
              const req: ChooseGeneralRequest = {
                requestId: '',
                playerId: player.playerId,
                timeoutMs: config.roomConfig.turnTimeoutSec * 1000,
                promptText: '请选择出战武将',
                cancellable: false,
                kind: 'choose_general',
                draftMode: config.roomConfig.draftMode,
                candidateGeneralIds:
                  idx === 0
                    ? ['jie_xusheng', 'xuyou']
                    : ['mou_huangzhong', 'liuzan'],
              };
              const resp = await port.ask(player.playerId, req, controller.signal);
              chosenGenerals.set(
                player.playerId,
                resp.generalId === 'mou_huangzhong'
                  ? 'mou_huangzhong'
                  : 'jie_xusheng'
              );
            })
          );

          roundNumber = 1;
          callbacks.onStateChange(projectState);
          callbacks.onFxEvents([
            {
              id: 'fx_1',
              timestamp: Date.now(),
              type: 'banner',
              textZh: '第 1 回合开始',
              tone: 'phase',
            },
          ]);

          // Step 2: Seat 0 play phase prompt
          const seat0 = config.players[0];
          const seat1 = config.players[1];
          const playReq: PlayPhaseRequest = {
            requestId: '',
            playerId: seat0.playerId,
            timeoutMs: config.roomConfig.turnTimeoutSec * 1000,
            promptText: '出牌阶段，请选择要使用的牌或结束阶段',
            cancellable: true,
            kind: 'play_phase',
            playableCards: [
              {
                cardId: SAMPLE_CARD_A.id,
                needsTarget: true,
                minTargets: 1,
                maxTargets: 1,
                validTargetIds: [seat1.playerId],
              },
            ],
            usableSkills: [],
          };
          await port.ask(seat0.playerId, playReq, controller.signal);

          victory = {
            winnerPlayerIds: [seat0.playerId],
            winnerLabelZh: `${seat0.nickname} 获胜`,
            reasonZh: '对手阵亡',
            rounds: 1,
            durationMs: 250,
          };
          callbacks.onStateChange(projectState);
          return victory;
        })();

        const surrenderPromise = new Promise<VictoryResult>((resolve) => {
          surrenderResolve = resolve;
        });

        // If surrendered while awaiting port.ask, resolve cleanly with surrender result.
        return Promise.race([
          matchPromise.catch((err) => {
            if (victory) return victory;
            throw err;
          }),
          surrenderPromise,
        ]);
      },
    };
  };
}

// ============================================================================
// 1. CustomAssetScanner Tests
// ============================================================================

describe('CustomAssetScanner', () => {
  it('handles missing directories gracefully without throwing', async () => {
    const missingDir = path.join(os.tmpdir(), `sgs-nonexistent-${Date.now()}`);
    const scanner = new CustomAssetScanner({ customAssetsDir: missingDir });
    const manifest = await scanner.scan();
    assert.deepEqual(manifest, { generals: {}, cards: {}, audio: {} });
  });

  it('scans general portraits and skill/death audio accurately', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'sgs-assets-'));
    try {
      await mkdir(path.join(tmpDir, 'generals'), { recursive: true });
      await mkdir(path.join(tmpDir, 'cards'), { recursive: true });
      await mkdir(path.join(tmpDir, 'audio'), { recursive: true });

      // Portraits (including duplicate formats to test priority + ignored README)
      await writeFile(path.join(tmpDir, 'generals', 'README.txt'), 'readme');
      await writeFile(path.join(tmpDir, 'generals', 'jie_xusheng.jpg'), 'jpg');
      await writeFile(path.join(tmpDir, 'generals', 'jie_xusheng.png'), 'png');
      await writeFile(path.join(tmpDir, 'generals', 'mou_huangzhong.webp'), 'webp');

      // Custom card art
      await writeFile(path.join(tmpDir, 'cards', 'sha.png'), 'card-sha');

      // Audio (numbered, unnumbered, multi-underscore skillId, death clip)
      await writeFile(path.join(tmpDir, 'audio', 'README.txt'), 'readme');
      await writeFile(path.join(tmpDir, 'audio', 'jie_xusheng_pojun_2.mp3'), 'a');
      await writeFile(path.join(tmpDir, 'audio', 'jie_xusheng_pojun_1.mp3'), 'a');
      await writeFile(path.join(tmpDir, 'audio', 'mou_huangzhong_liegong_mou_1.ogg'), 'a');
      await writeFile(path.join(tmpDir, 'audio', 'jie_xusheng_die.wav'), 'a');
      await writeFile(path.join(tmpDir, 'audio', 'xuyou_shicai.mp3'), 'a');

      const scanner = new CustomAssetScanner({ customAssetsDir: tmpDir });
      const manifest = await scanner.scan();

      assert.deepEqual(manifest.generals, {
        jie_xusheng: '/assets/custom/generals/jie_xusheng.png',
        mou_huangzhong: '/assets/custom/generals/mou_huangzhong.webp',
      });
      assert.deepEqual(manifest.cards, {
        sha: '/assets/custom/cards/sha.png',
      });

      assert.deepEqual(manifest.audio, {
        jie_xusheng_die: ['/assets/custom/audio/jie_xusheng_die.wav'],
        jie_xusheng_pojun: [
          '/assets/custom/audio/jie_xusheng_pojun_1.mp3',
          '/assets/custom/audio/jie_xusheng_pojun_2.mp3',
        ],
        mou_huangzhong_liegong_mou: [
          '/assets/custom/audio/mou_huangzhong_liegong_mou_1.ogg',
        ],
        xuyou_shicai: ['/assets/custom/audio/xuyou_shicai.mp3'],
      });
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});

// ============================================================================
// 2. RoomInteractionBridge Unit Tests
// ============================================================================

describe('RoomInteractionBridge', () => {
  it('enforces server-side validation, monotonic requestId, and atomic settleOnce', async () => {
    const sent: Array<{ playerId: string; msg: S2CMessage }> = [];
    const bridge = new RoomInteractionBridge(
      {
        sendToPlayer: (playerId, msg) => sent.push({ playerId, msg }),
        isAiSeat: () => false,
        isPlayerConnected: () => true,
        isPlayerTrustee: () => false,
        getDefaultTimeoutMs: () => 5000,
      },
      { aiDelayMs: 10, trusteeDelayMs: 10, offlineGraceMs: 50 }
    );

    const mockEngine: GameEngineHandle = {
      gameId: 'g1',
      start: async () => {
        throw new Error('unused');
      },
      abort: () => {},
      projectState: () => {
        throw new Error('unused');
      },
      validateResponse: (_pid, req, resp) => {
        if (resp.kind === 'choose_general' && req.kind === 'choose_general') {
          return req.candidateGeneralIds.includes(resp.generalId)
            ? { valid: true }
            : { valid: false, code: 'BAD_GEN', message: '非法武将' };
        }
        return { valid: false };
      },
      computeAiResponse: <R extends InteractionRequest>(_pid: string, req: R) =>
        ({
          kind: 'choose_general',
          requestId: req.requestId,
          generalId: 'jie_xusheng',
        }) as ResponseForRequest<R>,
    };
    bridge.attachEngine(mockEngine);

    const ac = new AbortController();
    const askPromise = bridge.ask(
      'p1',
      {
        kind: 'choose_general',
        requestId: '',
        playerId: 'p1',
        timeoutMs: 5000,
        promptText: '选将',
        cancellable: false,
        draftMode: 'random5',
        candidateGeneralIds: ['jie_xusheng', 'xuyou'],
      },
      ac.signal
    );

    const promptMsg = sent.find((s) => s.msg.type === 'PROMPT_REQUEST');
    assert.ok(promptMsg && promptMsg.msg.type === 'PROMPT_REQUEST');
    assert.equal(promptMsg.msg.request.requestId, 'req_1');

    // Non-cancellable prompt rejects PROMPT_CANCEL and stays alive
    const cancelAccepted = bridge.handlePromptCancel('p1', 'req_1');
    assert.equal(cancelAccepted, false);
    assert.equal(
      sent.some(
        (s) => s.msg.type === 'PROMPT_ERROR' && s.msg.code === 'NOT_CANCELLABLE'
      ),
      true
    );

    // Invalid general rejected by engine validator, keeps waiting
    const badAccepted = bridge.handlePromptResponse('p1', {
      kind: 'choose_general',
      requestId: 'req_1',
      generalId: 'liuzan',
    });
    assert.equal(badAccepted, false);
    assert.equal(
      sent.some((s) => s.msg.type === 'PROMPT_ERROR' && s.msg.code === 'BAD_GEN'),
      true
    );

    // Valid response resolves once
    const okAccepted = bridge.handlePromptResponse('p1', {
      kind: 'choose_general',
      requestId: 'req_1',
      generalId: 'xuyou',
    });
    assert.equal(okAccepted, true);

    // Second submission is safely rejected (atomic settleOnce)
    const dupAccepted = bridge.handlePromptResponse('p1', {
      kind: 'choose_general',
      requestId: 'req_1',
      generalId: 'jie_xusheng',
    });
    assert.equal(dupAccepted, false);

    const resolved = await askPromise;
    assert.equal(resolved.requestId, 'req_1');
    assert.equal(resolved.generalId, 'xuyou');
    assert.equal(
      sent.some((s) => s.msg.type === 'PROMPT_CLEAR' && s.msg.requestId === 'req_1'),
      true
    );
  });

  it('auto-plays on timeout and respects AbortSignal without leaking timers', async () => {
    const sent: S2CMessage[] = [];
    const bridge = new RoomInteractionBridge({
      sendToPlayer: (_pid, msg) => sent.push(msg),
      isAiSeat: () => false,
      isPlayerConnected: () => true,
      isPlayerTrustee: () => false,
      getDefaultTimeoutMs: () => 50,
    });

    const mockEngine: GameEngineHandle = {
      gameId: 'g2',
      start: async () => {
        throw new Error('unused');
      },
      abort: () => {},
      projectState: () => {
        throw new Error('unused');
      },
      validateResponse: () => ({ valid: true }),
      computeAiResponse: <R extends InteractionRequest>(_pid: string, req: R) =>
        ({
          kind: 'play_phase',
          requestId: req.requestId,
          action: 'end_phase',
        }) as ResponseForRequest<R>,
    };
    bridge.attachEngine(mockEngine);

    // 1) Timeout auto-play
    const ac1 = new AbortController();
    const res1 = await bridge.ask(
      'p1',
      {
        kind: 'play_phase',
        requestId: '',
        playerId: 'p1',
        timeoutMs: 40,
        promptText: '出牌',
        cancellable: true,
        playableCards: [],
        usableSkills: [],
      },
      ac1.signal
    );
    assert.equal(res1.requestId, 'req_1');
    assert.equal(res1.action, 'end_phase');

    // 2) Abort rejection
    const ac2 = new AbortController();
    const p2 = bridge.ask(
      'p1',
      {
        kind: 'play_phase',
        requestId: '',
        playerId: 'p1',
        timeoutMs: 10_000,
        promptText: '出牌',
        cancellable: true,
        playableCards: [],
        usableSkills: [],
      },
      ac2.signal
    );
    ac2.abort(new Error('match cancelled'));
    await assert.rejects(p2, /match cancelled/);
    assert.equal(bridge.hasPendingPrompt(), false);
  });
});

// ============================================================================
// 3. Integrated HTTP + WebSocket Server End-to-End Tests
// ============================================================================

describe('SgsServer HTTP + WebSocket Integration', () => {
  it('serves /healthz, /assets/manifest.json, 404 on missing assets, and full PvP + reconnect + rematch flow', async () => {
    const tmpAssets = await mkdtemp(path.join(os.tmpdir(), 'sgs-srv-assets-'));
    await mkdir(path.join(tmpAssets, 'generals'), { recursive: true });
    await writeFile(path.join(tmpAssets, 'generals', 'xuyou.png'), 'PNGDATA');

    const server = createSgsServer({
      createEngine: createMockEngineFactory(),
      customAssetsDir: tmpAssets,
      clientDistDir: path.join(tmpAssets, 'missing-client-dist'),
      heartbeatIntervalMs: 60_000,
      bridgeTiming: {
        aiDelayMs: 25,
        trusteeDelayMs: 20,
        offlineGraceMs: 2000,
        minReplayTimeoutMs: 500,
      },
    });

    const { port } = await server.listen(0, '127.0.0.1');
    const baseHttp = `http://127.0.0.1:${port}`;
    const baseWs = `ws://127.0.0.1:${port}/ws`;

    try {
      // HTTP /healthz
      const healthRes = await fetch(`${baseHttp}/healthz`);
      assert.equal(healthRes.status, 200);
      const health = (await healthRes.json()) as {
        ok: boolean;
        rooms: number;
        connections: number;
        uptimeSec: number;
      };
      assert.equal(health.ok, true);
      assert.equal(health.rooms, 0);
      assert.equal(health.connections, 0);

      // HTTP /assets/manifest.json
      const manifestRes = await fetch(`${baseHttp}/assets/manifest.json`);
      assert.equal(manifestRes.status, 200);
      assert.match(manifestRes.headers.get('cache-control') ?? '', /no-store/);
      const manifest = (await manifestRes.json()) as {
        generals: Record<string, string>;
        audio: Record<string, string[]>;
      };
      assert.equal(manifest.generals.xuyou, '/assets/custom/generals/xuyou.png');

      // Static custom asset + 404 on missing custom asset
      const imgRes = await fetch(`${baseHttp}/assets/custom/generals/xuyou.png`);
      assert.equal(imgRes.status, 200);
      assert.equal(await imgRes.text(), 'PNGDATA');

      const missingImgRes = await fetch(
        `${baseHttp}/assets/custom/generals/does_not_exist.png`
      );
      assert.equal(missingImgRes.status, 404);

      // Connect two human players
      const c1 = await TestWsClient.connect(baseWs);
      const c2 = await TestWsClient.connect(baseWs);

      // PING/PONG heartbeat check
      const pongPromise = c1.waitFor('PONG');
      c1.send({ type: 'PING', ts: 12345 });
      const pong = await pongPromise;
      assert.equal(pong.ts, 12345);

      // Player 1 creates a room (deterministic host_first for mock seat-index hand isolation assertions)
      const s1Promise = c1.waitFor('SESSION_ASSIGNED');
      const r1Promise = c1.waitFor('ROOM_STATE');
      c1.send({
        type: 'CREATE_ROOM',
        nickname: '主公一号',
        config: { turnOrderMode: 'host_first' },
      });
      const s1 = await s1Promise;
      const r1 = await r1Promise;
      const roomId = r1.room.roomId;
      assert.match(roomId, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/);

      // Host updates config
      const cfgUpdated = c1.waitFor(
        'ROOM_STATE',
        (m) => m.room.config.draftMode === 'free_pick'
      );
      c1.send({
        type: 'UPDATE_ROOM_CONFIG',
        config: { draftMode: 'free_pick', turnTimeoutSec: 25, mulliganCount: 2 },
      });
      const updatedRoom = await cfgUpdated;
      assert.equal(updatedRoom.room.config.turnTimeoutSec, 25);
      assert.equal(updatedRoom.room.config.mulliganCount, 2);

      // Player 2 joins room
      const s2Promise = c2.waitFor('SESSION_ASSIGNED');
      const p2RoomPromise = c2.waitFor(
        'ROOM_STATE',
        (m) => m.room.seats.filter((s) => s.status === 'human').length === 2
      );
      c2.send({ type: 'JOIN_ROOM', roomId, nickname: '反贼二号' });
      const s2 = await s2Promise;
      await p2RoomPromise;

      // Non-host cannot update config
      const notHostErr = c2.waitFor('ERROR', (m) => m.code === 'NOT_HOST');
      c2.send({ type: 'UPDATE_ROOM_CONFIG', config: { turnTimeoutSec: 15 } });
      await notHostErr;

      // Host starts game -> both receive GAME_STARTED + simultaneous choose_general prompts
      const p1DraftPrompt = c1.waitFor(
        'PROMPT_REQUEST',
        (m) => m.request.kind === 'choose_general'
      );
      const p2DraftPrompt = c2.waitFor(
        'PROMPT_REQUEST',
        (m) => m.request.kind === 'choose_general'
      );
      c1.send({ type: 'START_GAME' });
      const draft1 = await p1DraftPrompt;
      const draft2 = await p2DraftPrompt;

      // Both choose generals -> transition to playing & per-viewer GAME_STATE isolation!
      const p1StatePromise = c1.waitFor(
        'GAME_STATE',
        (m) => m.state.roundNumber === 1
      );
      const p2StatePromise = c2.waitFor(
        'GAME_STATE',
        (m) => m.state.roundNumber === 1
      );
      const p1PlayPromptPromise = c1.waitFor(
        'PROMPT_REQUEST',
        (m) => m.request.kind === 'play_phase'
      );
      const p1FxPromise = c1.waitFor('FX_EVENTS');

      c1.send({
        type: 'PROMPT_RESPONSE',
        response: {
          kind: 'choose_general',
          requestId: draft1.request.requestId,
          generalId: 'jie_xusheng',
        },
      });
      c2.send({
        type: 'PROMPT_RESPONSE',
        response: {
          kind: 'choose_general',
          requestId: draft2.request.requestId,
          generalId: 'mou_huangzhong',
        },
      });

      const [st1, st2, playPrompt, fxMsg] = await Promise.all([
        p1StatePromise,
        p2StatePromise,
        p1PlayPromptPromise,
        p1FxPromise,
      ]);

      // Verify strict per-viewer projection (P1 sees SAMPLE_CARD_A, P2 sees SAMPLE_CARD_B)
      assert.equal(st1.state.self.playerId, s1.playerId);
      assert.equal(st1.state.self.hand[0]?.id, SAMPLE_CARD_A.id);
      assert.equal(st2.state.self.playerId, s2.playerId);
      assert.equal(st2.state.self.hand[0]?.id, SAMPLE_CARD_B.id);
      assert.equal(fxMsg.events[0]?.type, 'banner');

      // Mid-game disconnect & REJOIN_ROOM replay for Player 1!
      await c1.close();
      const c1Rejoined = await TestWsClient.connect(baseWs);
      const replaySession = c1Rejoined.waitFor('SESSION_ASSIGNED');
      const replayRoom = c1Rejoined.waitFor('ROOM_STATE');
      const replayGame = c1Rejoined.waitFor('GAME_STATE');
      const replayPrompt = c1Rejoined.waitFor(
        'PROMPT_REQUEST',
        (m) => m.request.requestId === playPrompt.request.requestId
      );

      c1Rejoined.send({
        type: 'REJOIN_ROOM',
        roomId,
        sessionToken: s1.sessionToken,
      });

      const [rs, rr, rg, rp] = await Promise.all([
        replaySession,
        replayRoom,
        replayGame,
        replayPrompt,
      ]);
      assert.equal(rs.playerId, s1.playerId);
      assert.equal(rr.room.phase, 'playing');
      assert.equal(rg.state.self.hand[0]?.id, SAMPLE_CARD_A.id);
      assert.equal(rp.request.requestId, playPrompt.request.requestId);
      assert.ok(rp.request.timeoutMs <= 25_000 && rp.request.timeoutMs >= 500);

      // Invalid play_phase response returns PROMPT_ERROR and keeps waiting
      const promptErr = c1Rejoined.waitFor(
        'PROMPT_ERROR',
        (m) => m.code === 'ILLEGAL_CARD'
      );
      c1Rejoined.send({
        type: 'PROMPT_RESPONSE',
        response: {
          kind: 'play_phase',
          requestId: rp.request.requestId,
          action: 'use_card',
          cardId: 'forged_card_id',
        },
      });
      await promptErr;

      // Enable trustee -> AI completes play_phase -> GAME_OVER broadcast to both!
      const over1 = c1Rejoined.waitFor('GAME_OVER');
      const over2 = c2.waitFor('GAME_OVER');
      c1Rejoined.send({ type: 'SET_TRUSTEE', enabled: true });
      const [gOver1, gOver2] = await Promise.all([over1, over2]);
      assert.deepEqual(gOver1.result.winnerPlayerIds, [s1.playerId]);
      assert.equal(gOver2.finalState.self.playerId, s2.playerId);

      // PLAY_AGAIN cleanly starts a rematch!
      const rematchStarted = c1Rejoined.waitFor('GAME_STARTED');
      const rematchPrompt = c1Rejoined.waitFor(
        'PROMPT_REQUEST',
        (m) => m.request.kind === 'choose_general'
      );
      c1Rejoined.send({ type: 'PLAY_AGAIN' });
      const [rematchGameMsg, rematchDraft] = await Promise.all([
        rematchStarted,
        rematchPrompt,
      ]);
      assert.notEqual(rematchGameMsg.gameId, st1.state.gameId);
      assert.equal(rematchDraft.request.kind, 'choose_general');

      // SURRENDER resolves rematch cleanly
      const surrenderOver = c2.waitFor('GAME_OVER');
      c1Rejoined.send({ type: 'SURRENDER' });
      const sOver = await surrenderOver;
      assert.deepEqual(sOver.result.winnerPlayerIds, [s2.playerId]);

      await c1Rejoined.close();
      await c2.close();
    } finally {
      await server.close();
      await rm(tmpAssets, { recursive: true, force: true });
    }
  });

  it('supports CREATE_ROOM with vsAi: true and runs solo match vs AI to completion', async () => {
    const server = createSgsServer({
      createEngine: createMockEngineFactory(),
      bridgeTiming: { aiDelayMs: 15, trusteeDelayMs: 15, offlineGraceMs: 200 },
    });
    const { port } = await server.listen(0, '127.0.0.1');

    try {
      const client = await TestWsClient.connect(`ws://127.0.0.1:${port}/ws`);
      const roomPromise = client.waitFor('ROOM_STATE');
      client.send({
        type: 'CREATE_ROOM',
        nickname: '单人练手',
        vsAi: true,
        config: { turnOrderMode: 'host_first' },
      });
      const roomMsg = await roomPromise;

      assert.equal(roomMsg.room.seats.length, 2);
      assert.equal(roomMsg.room.seats[0].status, 'human');
      assert.equal(roomMsg.room.seats[1].status, 'ai');
      assert.equal(roomMsg.room.seats[1].isAi, true);

      // Start solo match: AI picks its general automatically while human picks theirs
      const draftPromptPromise = client.waitFor(
        'PROMPT_REQUEST',
        (m) => m.request.kind === 'choose_general'
      );
      client.send({ type: 'START_GAME' });
      const draftPrompt = await draftPromptPromise;

      const playPromptPromise = client.waitFor(
        'PROMPT_REQUEST',
        (m) => m.request.kind === 'play_phase'
      );
      client.send({
        type: 'PROMPT_RESPONSE',
        response: {
          kind: 'choose_general',
          requestId: draftPrompt.request.requestId,
          generalId: 'jie_xusheng',
        },
      });
      const playPrompt = await playPromptPromise;

      // Cancel (end_phase) finishes match
      const overPromise = client.waitFor('GAME_OVER');
      client.send({
        type: 'PROMPT_CANCEL',
        requestId: playPrompt.request.requestId,
      });
      const over = await overPromise;
      assert.equal(over.result.rounds, 1);

      // Leaving room deletes it since no humans remain
      client.send({ type: 'LEAVE_ROOM' });
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(server.roomManager.roomCount, 0);

      await client.close();
    } finally {
      await server.close();
    }
  });

  it('handles SessionStore replacement, ADD_AI/REMOVE_AI, host transfer, and idle GC cleanly', async () => {
    // Direct SessionStore test: replacing socket must not detach new socket when old closes
    const store = new SessionStore();
    let closedCode = 0;
    const fakeWsA = {
      OPEN: 1,
      CONNECTING: 0,
      readyState: 1,
      close(code: number) {
        closedCode = code;
      },
    } as unknown as WebSocket;
    const fakeWsB = {
      OPEN: 1,
      CONNECTING: 0,
      readyState: 1,
      close() {},
    } as unknown as WebSocket;

    const sess = store.createSession('  赵子龙  ', fakeWsA);
    assert.equal(sess.nickname, '赵子龙');
    assert.ok(sess.playerId.startsWith('p_'));
    assert.ok(sess.sessionToken.length >= 24);

    const bound = store.bindSocket(sess.sessionToken, fakeWsB, '神赵云');
    assert.ok(bound);
    assert.equal(bound.replacedWs, fakeWsA);
    assert.equal(closedCode, 4001);
    assert.equal(bound.session.nickname, '神赵云');
    // Late close of replaced socket must return null and preserve fakeWsB
    assert.equal(store.detachSocket(fakeWsA), null);
    assert.equal(store.getBySocket(fakeWsB)?.connected, true);

    // Live server: ADD_AI / REMOVE_AI, host transfer on leave, and idle room GC
    const server = createSgsServer({
      createEngine: createMockEngineFactory(),
      roomIdleTtlMs: 50,
      gcIntervalMs: 60_000,
    });
    const { port } = await server.listen(0, '127.0.0.1');
    const wsUrl = `ws://127.0.0.1:${port}/ws`;

    try {
      const host = await TestWsClient.connect(wsUrl);
      const guest = await TestWsClient.connect(wsUrl);

      // HELLO -> SESSION_ASSIGNED
      const helloSession = host.waitFor('SESSION_ASSIGNED');
      host.send({ type: 'HELLO', nickname: '房主' });
      const hs = await helloSession;
      assert.equal(hs.nickname, '房主');

      // Create room -> Add AI -> Remove AI -> Guest joins
      const created = host.waitFor('ROOM_STATE');
      host.send({ type: 'CREATE_ROOM', nickname: '房主' });
      const roomId = (await created).room.roomId;

      const aiAdded = host.waitFor(
        'ROOM_STATE',
        (m) => m.room.seats[1]?.status === 'ai'
      );
      host.send({ type: 'ADD_AI', seatIndex: 1 });
      await aiAdded;

      const aiRemoved = host.waitFor(
        'ROOM_STATE',
        (m) => m.room.seats[1]?.status === 'empty'
      );
      host.send({ type: 'REMOVE_AI', seatIndex: 1 });
      await aiRemoved;

      const guestJoined = guest.waitFor(
        'ROOM_STATE',
        (m) => m.room.seats.filter((s) => s.status === 'human').length === 2
      );
      // Lowercase roomId with whitespace should normalize cleanly
      guest.send({
        type: 'JOIN_ROOM',
        roomId: `  ${roomId.toLowerCase()} `,
        nickname: '客座',
      });
      await guestJoined;

      // Host leaves -> guest becomes new host
      const hostTransferred = guest.waitFor(
        'ROOM_STATE',
        (m) => m.room.seats.some((s) => s.nickname === '客座' && s.isHost)
      );
      host.send({ type: 'LEAVE_ROOM' });
      await hostTransferred;

      // Guest disconnects -> idle GC collects abandoned room after TTL
      await guest.close();
      await new Promise((r) => setTimeout(r, 70));
      const collected = server.roomManager.collectIdleRooms(Date.now());
      assert.equal(collected, 1);
      assert.equal(server.roomManager.roomCount, 0);

      await host.close();
    } finally {
      await server.close();
    }
  });

  it('runs a real @sgs/engine 1v1 match over WebSocket end-to-end and serves built client SPA', async () => {
    const server = createSgsServer({
      createEngine: createGameEngine,
      bridgeTiming: {
        aiDelayMs: 5,
        trusteeDelayMs: 5,
        offlineGraceMs: 50,
        paceScale: 0,
      },
    });
    const { port } = await server.listen(0, '127.0.0.1');

    try {
      // Built client SPA is served cleanly on /
      const spaRes = await fetch(`http://127.0.0.1:${port}/`);
      assert.equal(spaRes.status, 200);
      const html = await spaRes.text();
      assert.match(html, /<!doctype html>/i);

      // Connect and play a full real-engine match vs AI (using trustee to auto-play)
      const client = await TestWsClient.connect(`ws://127.0.0.1:${port}/ws`);

      const roomCreated = client.waitFor('ROOM_STATE');
      client.send({
        type: 'CREATE_ROOM',
        nickname: '实盘测试',
        vsAi: true,
        config: {
          enableBlankGenerals: true,
          mulliganCount: 0,
          turnTimeoutSec: 15,
        },
      });
      await roomCreated;

      const gameStarted = client.waitFor('GAME_STARTED');
      const firstState = client.waitFor('GAME_STATE');
      const gameOver = client.waitFor('GAME_OVER', undefined, 15_000);

      client.send({ type: 'START_GAME' });
      const startedMsg = await gameStarted;

      // Enable trustee mid-match so AI plays human seat to completion
      client.send({ type: 'SET_TRUSTEE', enabled: true });

      const [stateMsg, overMsg] = await Promise.all([firstState, gameOver]);

      assert.ok(startedMsg.gameId.length > 0);
      assert.equal(stateMsg.state.players.length, 2);
      assert.ok(overMsg.result.winnerPlayerIds.length >= 1);
      assert.ok(overMsg.finalState.victory !== null);

      await client.close();
    } finally {
      await server.close();
    }
  });

  it('toggles turnOrderMode (host_first/random), enforces host_first even after host transfer, broadcasts PvP thinking status, and supports RETURN_TO_ROOM', async () => {
    const server = createSgsServer({
      createEngine: createMockEngineFactory(),
      bridgeTiming: { aiDelayMs: 15, trusteeDelayMs: 15, offlineGraceMs: 200 },
    });
    const { port } = await server.listen(0, '127.0.0.1');
    const baseHttp = `http://127.0.0.1:${port}`;
    const baseWs = `ws://127.0.0.1:${port}/ws`;

    try {
      // /healthz exposes startedAt and pid for stale-server detection
      const hRes = await fetch(`${baseHttp}/healthz`);
      const health = (await hRes.json()) as {
        ok: boolean;
        startedAt?: number;
        pid?: number;
      };
      assert.equal(health.ok, true);
      assert.equal(typeof health.startedAt, 'number');
      assert.equal(health.pid, process.pid);

      const pA = await TestWsClient.connect(baseWs);
      const pB = await TestWsClient.connect(baseWs);
      const pC = await TestWsClient.connect(baseWs);

      // pA creates room in seat 0
      const createdP = pA.waitFor('ROOM_STATE');
      pA.send({ type: 'CREATE_ROOM', nickname: '初代房主' });
      const created = await createdP;
      const roomId = created.room.roomId;
      assert.equal(created.room.config.turnOrderMode, 'random');

      // Toggle to host_first via UPDATE_ROOM_CONFIG and verify persistence
      const hostFirstUpdated = pA.waitFor(
        'ROOM_STATE',
        (m) => m.room.config.turnOrderMode === 'host_first'
      );
      pA.send({
        type: 'UPDATE_ROOM_CONFIG',
        config: { turnOrderMode: 'host_first' },
      });
      const rHostFirst = await hostFirstUpdated;
      assert.equal(rHostFirst.room.config.turnOrderMode, 'host_first');

      // pB joins seat 1
      const sBP = pB.waitFor('SESSION_ASSIGNED');
      const joinedB = pB.waitFor(
        'ROOM_STATE',
        (m) => m.room.seats[1]?.status === 'human'
      );
      pB.send({ type: 'JOIN_ROOM', roomId, nickname: '继任房主' });
      const sB = await sBP;
      await joinedB;

      // pA leaves seat 0 -> pB (in seat 1!) becomes host
      const hostToB = pB.waitFor(
        'ROOM_STATE',
        (m) => m.room.hostPlayerId === sB.playerId
      );
      pA.send({ type: 'LEAVE_ROOM' });
      await hostToB;

      // pC joins seat 0 (earlier seat index than host pB in seat 1!)
      const joinedC = pC.waitFor(
        'ROOM_STATE',
        (m) => m.room.seats.filter((s) => s.status === 'human').length === 2
      );
      pC.send({ type: 'JOIN_ROOM', roomId, nickname: '后入客座' });
      await joinedC;

      // Start game with turnOrderMode === 'host_first' -> pB (host) MUST be seatIndex 0 (first mover)!
      const bDraftP = pB.waitFor(
        'PROMPT_REQUEST',
        (m) => m.request.kind === 'choose_general'
      );
      const cDraftP = pC.waitFor(
        'PROMPT_REQUEST',
        (m) => m.request.kind === 'choose_general'
      );
      const bStateP = pB.waitFor('GAME_STATE');
      pB.send({ type: 'START_GAME' });
      const [bDraft, cDraft, bState] = await Promise.all([
        bDraftP,
        cDraftP,
        bStateP,
      ]);

      const seat0Player = bState.state.players.find((p) => p.seatIndex === 0);
      assert.equal(seat0Player?.playerId, sB.playerId);

      // Finish draft -> mock engine prompts seat 0 (pB) for play_phase; pC MUST receive live thinking status for pB!
      const cThinkingP = pC.waitFor(
        'GAME_STATE',
        (m) =>
          m.state.thinkingPlayerId === sB.playerId &&
          typeof m.state.thinkingLabelZh === 'string' &&
          m.state.thinkingLabelZh.includes('出牌')
      );
      const bPlayP = pB.waitFor(
        'PROMPT_REQUEST',
        (m) => m.request.kind === 'play_phase'
      );
      pB.send({
        type: 'PROMPT_RESPONSE',
        response: {
          kind: 'choose_general',
          requestId: bDraft.request.requestId,
          generalId: 'jie_xusheng',
        },
      });
      pC.send({
        type: 'PROMPT_RESPONSE',
        response: {
          kind: 'choose_general',
          requestId: cDraft.request.requestId,
          generalId: 'mou_huangzhong',
        },
      });
      const [cThinking, bPlay] = await Promise.all([cThinkingP, bPlayP]);
      assert.equal(cThinking.state.thinkingPlayerId, sB.playerId);

      // End play_phase -> GAME_OVER
      const overB = pB.waitFor('GAME_OVER');
      const overC = pC.waitFor('GAME_OVER');
      pB.send({
        type: 'PROMPT_RESPONSE',
        response: {
          kind: 'play_phase',
          requestId: bPlay.request.requestId,
          action: 'end_phase',
        },
      });
      await Promise.all([overB, overC]);

      // Non-host cannot RETURN_TO_ROOM
      const notHostErr = pC.waitFor('ERROR', (m) => m.code === 'NOT_HOST');
      pC.send({ type: 'RETURN_TO_ROOM' });
      await notHostErr;

      // Host sends RETURN_TO_ROOM -> both return to waiting phase cleanly & can update config again!
      const waitB = pB.waitFor('ROOM_STATE', (m) => m.room.phase === 'waiting');
      const waitC = pC.waitFor('ROOM_STATE', (m) => m.room.phase === 'waiting');
      pB.send({ type: 'RETURN_TO_ROOM' });
      await Promise.all([waitB, waitC]);

      const backToRandom = pB.waitFor(
        'ROOM_STATE',
        (m) => m.room.config.turnOrderMode === 'random'
      );
      pB.send({
        type: 'UPDATE_ROOM_CONFIG',
        config: { turnOrderMode: 'random' },
      });
      const randomRoom = await backToRandom;
      assert.equal(randomRoom.room.config.turnOrderMode, 'random');

      await pA.close();
      await pB.close();
      await pC.close();
    } finally {
      await server.close();
    }
  });

  it('relays SEND_CHAT / CHAT_MESSAGE with preset resolution, sanitization, max length, and rate limit', async () => {
    const server = createSgsServer({
      createEngine: createMockEngineFactory(),
    });
    const { port } = await server.listen(0, '127.0.0.1');
    const baseWs = `ws://127.0.0.1:${port}/ws`;

    try {
      const p1 = await TestWsClient.connect(baseWs);
      const p2 = await TestWsClient.connect(baseWs);

      const s1P = p1.waitFor('SESSION_ASSIGNED');
      const createdP = p1.waitFor('ROOM_STATE');
      p1.send({ type: 'CREATE_ROOM', nickname: '周瑜' });
      const [s1, created] = await Promise.all([s1P, createdP]);
      const roomId = created.room.roomId;

      const joinedP = p2.waitFor(
        'ROOM_STATE',
        (m) => m.room.seats.filter((s) => s.status === 'human').length === 2
      );
      p2.send({ type: 'JOIN_ROOM', roomId, nickname: '小乔' });
      await joinedP;

      // 1) Preset chat broadcasts to both humans with canonical preset text
      const c1Preset = p1.waitFor('CHAT_MESSAGE');
      const c2Preset = p2.waitFor('CHAT_MESSAGE');
      p1.send({ type: 'SEND_CHAT', text: '', presetId: 'hurry' });
      const [m1, m2] = await Promise.all([c1Preset, c2Preset]);
      assert.equal(m1.playerId, s1.playerId);
      assert.equal(m1.presetId, 'hurry');
      assert.equal(m1.text, '快点吧，我等得花儿都谢了！');
      assert.equal(m2.text, m1.text);

      // 2) Immediate spam from same player is rate-limited
      const rateErr = p1.waitFor('ERROR', (m) => m.code === 'CHAT_RATE_LIMITED');
      p1.send({ type: 'SEND_CHAT', text: '刷屏' });
      await rateErr;

      // 3) Custom text trims control chars & enforces 40-char cap
      const c1Custom = p1.waitFor('CHAT_MESSAGE');
      p2.send({
        type: 'SEND_CHAT',
        text: `  你好\n世界${'啊'.repeat(50)}`,
      });
      const customMsg = await c1Custom;
      assert.equal(customMsg.nickname, '小乔');
      assert.equal(customMsg.text.includes('\n'), false);
      assert.equal(customMsg.text.length, 40);
      assert.equal(customMsg.text.startsWith('你好 世界'), true);

      await p1.close();
      await p2.close();
    } finally {
      await server.close();
    }
  });

  it('reclaims disconnected waiting seat by same nickname and lets host KICK_SEAT offline player', async () => {
    const server = createSgsServer({
      createEngine: createMockEngineFactory(),
    });
    const { port } = await server.listen(0, '127.0.0.1');
    const baseWs = `ws://127.0.0.1:${port}/ws`;

    try {
      const host = await TestWsClient.connect(baseWs);
      const g1 = await TestWsClient.connect(baseWs);

      const createdP = host.waitFor('ROOM_STATE');
      host.send({ type: 'CREATE_ROOM', nickname: '房主' });
      const roomId = (await createdP).room.roomId;

      const joinedP = host.waitFor(
        'ROOM_STATE',
        (m) => m.room.seats.filter((s) => s.status === 'human').length === 2
      );
      g1.send({ type: 'JOIN_ROOM', roomId, nickname: '小乔' });
      await joinedP;

      // Guest disconnects in waiting room
      const offlineP = host.waitFor(
        'ROOM_STATE',
        (m) => m.room.seats[1]?.connected === false
      );
      await g1.close();
      await offlineP;

      // Different nickname hits ROOM_FULL
      const stranger = await TestWsClient.connect(baseWs);
      const fullErr = stranger.waitFor('ERROR', (m) => m.code === 'ROOM_FULL');
      stranger.send({ type: 'JOIN_ROOM', roomId, nickname: '路人甲' });
      await fullErr;

      // Same nickname on a brand-new session reclaims the disconnected seat cleanly
      const g2 = await TestWsClient.connect(baseWs);
      const reclaimedP = host.waitFor(
        'ROOM_STATE',
        (m) => m.room.seats[1]?.connected === true && m.room.seats[1]?.nickname === '小乔'
      );
      const g2RoomP = g2.waitFor('ROOM_STATE', (m) => m.room.roomId === roomId);
      g2.send({ type: 'JOIN_ROOM', roomId, nickname: '小乔' });
      await Promise.all([reclaimedP, g2RoomP]);

      // Disconnect again, host kicks offline seat -> stranger can now join
      const offline2P = host.waitFor(
        'ROOM_STATE',
        (m) => m.room.seats[1]?.connected === false
      );
      await g2.close();
      await offline2P;

      const emptyP = host.waitFor(
        'ROOM_STATE',
        (m) => m.room.seats[1]?.status === 'empty'
      );
      host.send({ type: 'KICK_SEAT', seatIndex: 1 });
      await emptyP;

      const strangerIn = stranger.waitFor('ROOM_STATE', (m) => m.room.roomId === roomId);
      stranger.send({ type: 'JOIN_ROOM', roomId, nickname: '路人甲' });
      await strangerIn;

      await host.close();
      await stranger.close();
    } finally {
      await server.close();
    }
  });
});
