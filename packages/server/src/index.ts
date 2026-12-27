import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGameEngine } from '@sgs/engine';
import { createSgsServer, resolveDefaultRepoRoot } from './server.js';

export { createSgsServer, resolveDefaultRepoRoot } from './server.js';
export { CustomAssetScanner } from './assets/CustomAssetScanner.js';
export { RoomInteractionBridge } from './bridge/RoomInteractionBridge.js';
export { GameRoom, MODE_CAPACITIES } from './room/GameRoom.js';
export { RoomManager } from './room/RoomManager.js';
export { SessionStore } from './room/SessionStore.js';

function isDirectEntry(): boolean {
  const entryArg = process.argv[1];
  if (!entryArg) return false;
  const currentFile = path.resolve(fileURLToPath(import.meta.url));
  const invokedFile = path.resolve(entryArg);
  if (process.platform === 'win32') {
    return currentFile.toLowerCase() === invokedFile.toLowerCase();
  }
  return currentFile === invokedFile;
}

async function main(): Promise<void> {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '0.0.0.0';
  const idleTtlEnv = Number(process.env.ROOM_IDLE_TTL_MS);
  const roomIdleTtlMs =
    Number.isFinite(idleTtlEnv) && idleTtlEnv > 0 ? idleTtlEnv : undefined;

  const server = createSgsServer({
    createEngine: createGameEngine,
    roomIdleTtlMs,
  });

  // Initial scan on startup so custom asset count is visible in logs immediately.
  const initialManifest = await server.assetScanner.scan();
  const generalCount = Object.keys(initialManifest.generals).length;
  const audioCount = Object.values(initialManifest.audio).reduce(
    (sum, urls) => sum + urls.length,
    0
  );

  const bound = await server.listen(port, host);
  console.log(
    `[sgs-server] Listening on http://${bound.host}:${bound.port} (WS: /ws, healthz: /healthz)`
  );
  console.log(
    `[sgs-server] Custom assets discovered: ${generalCount} general portrait(s), ${audioCount} audio clip(s)`
  );

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[sgs-server] Received ${signal}, shutting down gracefully...`);
    void server
      .close()
      .then(() => {
        console.log('[sgs-server] Shutdown complete.');
        process.exit(0);
      })
      .catch((err) => {
        console.error('[sgs-server] Error during shutdown:', err);
        process.exit(1);
      });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

if (isDirectEntry()) {
  void main().catch((err) => {
    console.error('[sgs-server] Fatal startup error:', err);
    process.exit(1);
  });
}
