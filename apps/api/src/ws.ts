import type { WebSocket } from 'ws';

const orgSockets = new Map<string, Set<WebSocket>>();

export function registerOrgSocket(orgId: string, socket: WebSocket): void {
  let set = orgSockets.get(orgId);
  if (!set) {
    set = new Set();
    orgSockets.set(orgId, set);
  }
  set.add(socket);

  socket.on('close', () => {
    set?.delete(socket);
    if (set && set.size === 0) {
      orgSockets.delete(orgId);
    }
  });
}

export function broadcastOrgEvent(orgId: string, payload: Record<string, unknown>): void {
  const set = orgSockets.get(orgId);
  if (!set || set.size === 0) return;
  const serialized = JSON.stringify(payload);
  for (const sock of set) {
    if (sock.readyState === 1) {
      try {
        sock.send(serialized);
      } catch {
        // Ignore closed socket errors
      }
    }
  }
}
