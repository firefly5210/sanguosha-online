import { existsSync } from 'node:fs';
import { createServer, type Server as HttpServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express, type Request, type Response } from 'express';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import type { C2SMessage, CreateGameEngineFn } from '@sgs/shared';
import { CustomAssetScanner } from './assets/CustomAssetScanner.js';
import type { BridgeTimingConfig } from './bridge/RoomInteractionBridge.js';
import { RoomManager, sendWsMessage } from './room/RoomManager.js';
import { SessionStore } from './room/SessionStore.js';

const DEFAULT_HEARTBEAT_INTERVAL_MS = 25_000;
const WS_MAX_PAYLOAD_BYTES = 256 * 1024;

export interface SgsServerOptions {
  createEngine: CreateGameEngineFn;
  /** Absolute path to monorepo root; auto-resolved from server directory when omitted. */
  repoRoot?: string;
  /** Override `<repoRoot>/packages/client/dist`. */
  clientDistDir?: string;
  /** Override `<repoRoot>/assets/custom`. */
  customAssetsDir?: string;
  /** WebSocket ping interval in milliseconds (defaults to 25000ms for cloud proxy keepalive). */
  heartbeatIntervalMs?: number;
  /** Idle room garbage collection TTL in milliseconds. */
  roomIdleTtlMs?: number;
  /** Idle GC check interval in milliseconds. */
  gcIntervalMs?: number;
  /** Optional bridge timing overrides (useful for tests). */
  bridgeTiming?: Partial<BridgeTimingConfig>;
}

export interface SgsServerInstance {
  readonly app: Express;
  readonly httpServer: HttpServer;
  readonly wss: WebSocketServer;
  readonly sessionStore: SessionStore;
  readonly roomManager: RoomManager;
  readonly assetScanner: CustomAssetScanner;
  listen(port?: number, host?: string): Promise<{ port: number; host: string }>;
  close(): Promise<void>;
}

export function resolveDefaultRepoRoot(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  // Works identically from both `packages/server/src` (tsx) and `packages/server/dist` (node).
  return path.resolve(currentDir, '..', '..', '..');
}

/**
 * Constructs the integrated Express + WebSocket server instance serving:
 * - WebSocket `/ws` with 25s ping/pong heartbeat & room/game message routing
 * - `GET /healthz`
 * - `GET /assets/manifest.json` (fresh scan of custom portraits & voices)
 * - Static custom assets at `/assets/custom`
 * - Built React SPA from `packages/client/dist` with graceful dev fallback
 */
export function createSgsServer(options: SgsServerOptions): SgsServerInstance {
  const startedAt = Date.now();
  const repoRoot = options.repoRoot ?? resolveDefaultRepoRoot();
  const clientDistDir =
    options.clientDistDir ?? path.join(repoRoot, 'packages', 'client', 'dist');
  const clientIndexHtml = path.join(clientDistDir, 'index.html');
  const customAssetsDir =
    options.customAssetsDir ?? path.join(repoRoot, 'assets', 'custom');

  const assetScanner = new CustomAssetScanner({
    customAssetsDir,
    publicBaseUrl: '/assets/custom',
  });
  const sessionStore = new SessionStore();
  const roomManager = new RoomManager({
    createEngine: options.createEngine,
    sessionStore,
    idleTtlMs: options.roomIdleTtlMs,
    gcIntervalMs: options.gcIntervalMs,
    bridgeTiming: options.bridgeTiming,
  });

  const app = express();
  app.disable('x-powered-by');

  const httpServer = createServer(app);
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    maxPayload: WS_MAX_PAYLOAD_BYTES,
  });

  // --------------------------------------------------------------------------
  // HTTP Routes
  // --------------------------------------------------------------------------

  app.get('/healthz', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      rooms: roomManager.roomCount,
      connections: wss.clients.size,
      uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
      startedAt,
      pid: process.pid,
    });
  });

  app.get('/assets/manifest.json', async (_req: Request, res: Response) => {
    try {
      const manifest = await assetScanner.scan();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.status(200).json(manifest);
    } catch (err) {
      console.error('[Server] Failed to scan custom assets:', err);
      res.status(500).json({ error: 'Failed to scan custom assets' });
    }
  });

  // Serve user-dropped custom portraits & audio files.
  app.use(
    '/assets/custom',
    express.static(customAssetsDir, {
      fallthrough: true,
      maxAge: '5m',
    })
  );

  // Never fall back to SPA index.html for missing `/assets/*` files so client
  // image/audio `onerror` fallback triggers reliably.
  app.use('/assets', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Asset not found' });
  });

  // Serve compiled client bundle when present; safely passes through during dev.
  app.use(
    express.static(clientDistDir, {
      index: false,
      maxAge: '1h',
    })
  );

  // SPA history fallback for all non-API/non-asset GET routes.
  app.get('*', (req: Request, res: Response) => {
    if (req.path === '/ws' || req.path.startsWith('/ws/')) {
      res.status(426).send('Upgrade Required');
      return;
    }

    if (existsSync(clientIndexHtml)) {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(clientIndexHtml);
      return;
    }

    res
      .status(200)
      .type('text/plain; charset=utf-8')
      .send(
        'Sanguosha Online server is running.\n' +
          'Client SPA has not been built yet (packages/client/dist/index.html missing).\n' +
          'In development, open the Vite dev server (http://localhost:5173) or run `pnpm build`.'
      );
  });

  // --------------------------------------------------------------------------
  // WebSocket Heartbeat (25s ping/pong) & Message Router
  // --------------------------------------------------------------------------

  const aliveSockets = new WeakMap<WebSocket, boolean>();
  const heartbeatIntervalMs =
    options.heartbeatIntervalMs !== undefined && options.heartbeatIntervalMs > 0
      ? options.heartbeatIntervalMs
      : DEFAULT_HEARTBEAT_INTERVAL_MS;

  const heartbeatTimer = setInterval(() => {
    for (const ws of wss.clients) {
      if (aliveSockets.get(ws) === false) {
        ws.terminate();
        continue;
      }
      aliveSockets.set(ws, false);
      try {
        ws.ping();
      } catch {
        ws.terminate();
      }
    }
  }, heartbeatIntervalMs);
  heartbeatTimer.unref();

  wss.on('connection', (ws: WebSocket) => {
    aliveSockets.set(ws, true);

    ws.on('pong', () => {
      aliveSockets.set(ws, true);
      sessionStore.touchSocket(ws);
    });

    ws.on('message', (raw: RawData) => {
      aliveSockets.set(ws, true);
      sessionStore.touchSocket(ws);
      handleRawMessage(ws, raw, sessionStore, roomManager);
    });

    ws.on('error', (err: Error) => {
      console.error('[WS] Socket error:', err.message);
    });

    ws.on('close', () => {
      roomManager.handleSocketClosed(ws);
    });
  });

  let closed = false;

  async function listen(
    port = Number(process.env.PORT) || 3000,
    host = process.env.HOST || '0.0.0.0'
  ): Promise<{ port: number; host: string }> {
    return new Promise((resolve, reject) => {
      const onError = (err: Error) => {
        httpServer.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        httpServer.off('error', onError);
        const addr = httpServer.address();
        const actualPort =
          typeof addr === 'object' && addr !== null ? addr.port : port;
        resolve({ port: actualPort, host });
      };

      httpServer.once('error', onError);
      httpServer.once('listening', onListening);
      httpServer.listen(port, host);
    });
  }

  async function close(): Promise<void> {
    if (closed) return;
    closed = true;

    clearInterval(heartbeatTimer);
    roomManager.shutdown('服务器正在关闭');

    for (const ws of wss.clients) {
      try {
        ws.close(1001, 'Server shutting down');
      } catch {
        ws.terminate();
      }
    }

    await new Promise<void>((resolve) => {
      wss.close(() => resolve());
    });

    if (httpServer.listening) {
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
      });
    }
  }

  return {
    app,
    httpServer,
    wss,
    sessionStore,
    roomManager,
    assetScanner,
    listen,
    close,
  };
}

// ============================================================================
// WebSocket C2S Message Parser & Dispatcher
// ============================================================================

function handleRawMessage(
  ws: WebSocket,
  raw: RawData,
  sessionStore: SessionStore,
  roomManager: RoomManager
): void {
  const parsed = parseC2SMessage(raw);
  if (!parsed) {
    sendWsMessage(ws, {
      type: 'ERROR',
      code: 'INVALID_MESSAGE',
      message: '无效的消息格式',
    });
    return;
  }

  try {
    dispatchMessage(ws, parsed, sessionStore, roomManager);
  } catch (err) {
    console.error(`[WS] Unhandled error for ${parsed.type}:`, err);
    sendWsMessage(ws, {
      type: 'ERROR',
      code: 'INTERNAL_ERROR',
      message: '服务器处理请求失败',
    });
  }
}

function dispatchMessage(
  ws: WebSocket,
  msg: C2SMessage,
  sessionStore: SessionStore,
  roomManager: RoomManager
): void {
  switch (msg.type) {
    case 'PING': {
      sendWsMessage(ws, {
        type: 'PONG',
        ts: typeof msg.ts === 'number' ? msg.ts : Date.now(),
      });
      return;
    }

    case 'PONG': {
      return;
    }

    case 'HELLO': {
      roomManager.handleHello(ws, msg.nickname, msg.sessionToken);
      return;
    }

    case 'CREATE_ROOM': {
      roomManager.createRoom(ws, msg.nickname, msg.config, msg.vsAi);
      return;
    }

    case 'JOIN_ROOM': {
      const result = roomManager.joinRoom(ws, msg.roomId, msg.nickname);
      if (!result.ok) {
        sendWsMessage(ws, {
          type: 'ERROR',
          code: result.code ?? 'JOIN_FAILED',
          message: result.message ?? '加入房间失败',
        });
      }
      return;
    }

    case 'REJOIN_ROOM': {
      const result = roomManager.rejoinRoom(ws, msg.roomId, msg.sessionToken);
      if (!result.ok) {
        sendWsMessage(ws, {
          type: 'ERROR',
          code: result.code ?? 'REJOIN_FAILED',
          message: result.message ?? '重连房间失败',
        });
      }
      return;
    }

    case 'LEAVE_ROOM': {
      const session = sessionStore.getBySocket(ws);
      if (!session) return;
      roomManager.leaveCurrentRoom(session.playerId);
      return;
    }

    case 'UPDATE_ROOM_CONFIG': {
      const ctx = requireSeatedRoom(ws, sessionStore, roomManager);
      if (!ctx) return;
      const result = ctx.room.updateConfig(ctx.playerId, msg.config ?? {});
      sendIfError(ws, result);
      return;
    }

    case 'ADD_AI': {
      const ctx = requireSeatedRoom(ws, sessionStore, roomManager);
      if (!ctx) return;
      const result = ctx.room.addAi(ctx.playerId, msg.seatIndex);
      sendIfError(ws, result);
      return;
    }

    case 'REMOVE_AI': {
      const ctx = requireSeatedRoom(ws, sessionStore, roomManager);
      if (!ctx) return;
      const result = ctx.room.removeAi(ctx.playerId, msg.seatIndex);
      sendIfError(ws, result);
      return;
    }

    case 'KICK_SEAT': {
      const ctx = requireSeatedRoom(ws, sessionStore, roomManager);
      if (!ctx) return;
      const result = ctx.room.kickSeat(ctx.playerId, msg.seatIndex);
      sendIfError(ws, result);
      return;
    }

    case 'SET_READY': {
      const ctx = requireSeatedRoom(ws, sessionStore, roomManager);
      if (!ctx) return;
      const result = ctx.room.setReady(ctx.playerId, msg.ready);
      sendIfError(ws, result);
      return;
    }

    case 'START_GAME': {
      const ctx = requireSeatedRoom(ws, sessionStore, roomManager);
      if (!ctx) return;
      const result = ctx.room.startGame(ctx.playerId);
      sendIfError(ws, result);
      return;
    }

    case 'PLAY_AGAIN': {
      const ctx = requireSeatedRoom(ws, sessionStore, roomManager);
      if (!ctx) return;
      const result = ctx.room.playAgain(ctx.playerId);
      sendIfError(ws, result);
      return;
    }

    case 'RETURN_TO_ROOM': {
      const ctx = requireSeatedRoom(ws, sessionStore, roomManager);
      if (!ctx) return;
      const result = ctx.room.returnToWaitingRoom(ctx.playerId);
      sendIfError(ws, result);
      return;
    }

    case 'SURRENDER': {
      const ctx = requireSeatedRoom(ws, sessionStore, roomManager);
      if (!ctx) return;
      const result = ctx.room.surrender(ctx.playerId);
      sendIfError(ws, result);
      return;
    }

    case 'SET_TRUSTEE': {
      const ctx = requireSeatedRoom(ws, sessionStore, roomManager);
      if (!ctx) return;
      const result = ctx.room.setTrustee(ctx.playerId, msg.enabled);
      sendIfError(ws, result);
      return;
    }

    case 'SEND_CHAT': {
      const ctx = requireSeatedRoom(ws, sessionStore, roomManager);
      if (!ctx) return;
      const rawText = typeof msg.text === 'string' ? msg.text : '';
      const presetId = typeof msg.presetId === 'string' ? msg.presetId : undefined;
      const result = ctx.room.sendChat(ctx.playerId, rawText, presetId);
      sendIfError(ws, result);
      return;
    }

    case 'PROMPT_RESPONSE': {
      const ctx = requireSeatedRoom(ws, sessionStore, roomManager);
      if (!ctx) return;
      if (
        !msg.response ||
        typeof msg.response !== 'object' ||
        typeof msg.response.requestId !== 'string' ||
        typeof msg.response.kind !== 'string'
      ) {
        sendWsMessage(ws, {
          type: 'ERROR',
          code: 'INVALID_MESSAGE',
          message: '响应消息缺少必要字段',
        });
        return;
      }
      ctx.room.handlePromptResponse(ctx.playerId, msg.response);
      return;
    }

    case 'PROMPT_CANCEL': {
      const ctx = requireSeatedRoom(ws, sessionStore, roomManager);
      if (!ctx) return;
      if (typeof msg.requestId !== 'string' || msg.requestId.length === 0) {
        sendWsMessage(ws, {
          type: 'ERROR',
          code: 'INVALID_MESSAGE',
          message: '取消操作缺少 requestId',
        });
        return;
      }
      ctx.room.handlePromptCancel(ctx.playerId, msg.requestId);
      return;
    }

    default: {
      sendWsMessage(ws, {
        type: 'ERROR',
        code: 'UNKNOWN_MESSAGE_TYPE',
        message: '不支持的消息类型',
      });
    }
  }
}

function requireSeatedRoom(
  ws: WebSocket,
  sessionStore: SessionStore,
  roomManager: RoomManager
) {
  const session = sessionStore.getBySocket(ws);
  if (!session) {
    sendWsMessage(ws, {
      type: 'ERROR',
      code: 'NO_SESSION',
      message: '请先建立连接会话',
    });
    return null;
  }

  const room = roomManager.getRoomForPlayer(session.playerId);
  if (!room) {
    sendWsMessage(ws, {
      type: 'ERROR',
      code: 'NOT_IN_ROOM',
      message: '您当前不在任何房间中',
    });
    return null;
  }

  return { playerId: session.playerId, room };
}

function sendIfError(
  ws: WebSocket,
  result: { ok: boolean; code?: string; message?: string }
): void {
  if (!result.ok) {
    sendWsMessage(ws, {
      type: 'ERROR',
      code: result.code ?? 'ACTION_FAILED',
      message: result.message ?? '操作失败',
    });
  }
}

function parseC2SMessage(raw: RawData): C2SMessage | null {
  try {
    const text =
      typeof raw === 'string'
        ? raw
        : Buffer.isBuffer(raw)
          ? raw.toString('utf8')
          : Array.isArray(raw)
            ? Buffer.concat(raw).toString('utf8')
            : Buffer.from(raw).toString('utf8');

    const data: unknown = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return null;
    }
    const maybeType = (data as Record<string, unknown>).type;
    if (typeof maybeType !== 'string' || maybeType.length === 0) {
      return null;
    }
    return data as C2SMessage;
  } catch {
    return null;
  }
}
