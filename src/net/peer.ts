import type { DataConnection, Peer as PeerType } from 'peerjs';
import type { Room } from './room';
import type { Link, ToGuest, ToHost } from './protocol';

/**
 * Liaison directe entre appareils, comme dans « Lettres » : le serveur public de PeerJS ne sert qu'à se trouver,
 * à partir du code. Les messages passent ensuite d'un appareil à l'autre, chiffrés par WebRTC.
 */
const PREFIX = 'poker-ia-table-';
const RETRY = 2500;
const PING_EVERY = 4000;
/** Sans nouvelles depuis ce délai, l'autre appareil est considéré comme absent (téléphone verrouillé, réseau perdu). */
const SILENCE = 13_000;
const CONNECT_TIMEOUT = 15_000;

const library = async () => (await import('peerjs')).Peer;

const linkOf = <Out>(c: DataConnection): Link<Out> => ({
  send: (m) => { if (c.open) c.send(m); },
  // Laisse partir le dernier message avant de couper.
  close: () => { setTimeout(() => c.close(), 300); },
});

export interface Opened { close(): void }

/** Ouvre la table sous son code et la garde joignable, même après un passage par une autre app. */
export async function openRoom(room: Room, onStatus: (reachable: boolean) => void): Promise<Opened> {
  const Peer = await library();
  let peer: PeerType | null = null;
  let closed = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const again = () => {
    clearTimeout(retry);
    if (!closed) retry = setTimeout(revive, RETRY);
  };
  const revive = () => {
    if (closed || document.visibilityState === 'hidden') return;
    if (!peer || peer.destroyed) open();
    else if (peer.disconnected) {
      peer.reconnect();
      again();
    }
  };
  const open = () => {
    const mine: PeerType = new Peer(PREFIX + room.code, { debug: 0 });
    peer = mine;
    mine.on('open', () => onStatus(true));
    mine.on('disconnected', () => {
      if (closed) return;
      onStatus(false);
      again();
    });
    mine.on('error', () => {
      // Le code peut rester réservé quelques secondes par notre propre connexion précédente.
      if (closed || mine !== peer || mine.open) return;
      onStatus(false);
      if (!mine.destroyed) mine.destroy();
      again();
    });
    mine.on('connection', (c) => {
      const { receive, closed: gone } = room.accept(linkOf<ToGuest>(c));
      let last = Date.now();
      const watch = setInterval(() => {
        if (Date.now() - last < SILENCE) return;
        end();
        c.close();
      }, PING_EVERY);
      const end = () => {
        clearInterval(watch);
        gone();
      };
      c.on('data', (m) => {
        last = Date.now();
        receive(m);
      });
      c.on('close', end);
      c.on('error', end);
    });
  };
  open();
  document.addEventListener('visibilitychange', revive);
  return {
    close() {
      closed = true;
      clearTimeout(retry);
      document.removeEventListener('visibilitychange', revive);
      room.close();
      const last = peer;
      setTimeout(() => last?.destroy(), 500); // le temps de prévenir les invités
    },
  };
}

export type JoinState = 'connecting' | 'absent' | 'offline' | 'online';

/** Rejoint une table et s'y reconnecte tout seul après chaque coupure. */
export async function joinRoom(
  code: string, handlers: { onState(s: JoinState): void; onMessage(m: ToGuest): void },
): Promise<Link<ToHost>> {
  const Peer = await library();
  let peer: PeerType | null = null;
  let conn: DataConnection | null = null;
  let closed = false;
  let last = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const fail = (state: JoinState) => {
    const lost = conn;
    conn = null;
    lost?.close();
    clearTimeout(retry);
    if (closed) return;
    handlers.onState(state);
    retry = setTimeout(connect, RETRY);
  };
  const dial = (from: PeerType) => {
    const c = from.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    conn = c;
    last = Date.now();
    c.on('open', () => {
      if (c !== conn) return;
      last = Date.now();
      handlers.onState('online');
    });
    c.on('data', (m) => {
      if (c !== conn) return;
      last = Date.now();
      handlers.onMessage(m as ToGuest);
    });
    c.on('close', () => { if (c === conn) fail('offline'); });
    c.on('error', () => { if (c === conn) fail('offline'); });
  };
  const connect = () => {
    if (closed) return;
    if (peer && !peer.destroyed && !peer.disconnected) {
      if (peer.open) dial(peer);
      return;
    }
    peer?.destroy();
    const mine: PeerType = new Peer({ debug: 0 });
    peer = mine;
    mine.on('open', () => { if (mine === peer && !conn) dial(mine); });
    mine.on('error', (e) => {
      if (mine !== peer || conn?.open) return;
      if (e.type !== 'peer-unavailable') mine.destroy();
      fail(e.type === 'peer-unavailable' ? 'absent' : 'offline');
    });
  };
  const beat = setInterval(() => {
    if (!conn) return;
    if (conn.open) conn.send({ t: 'ping' } satisfies ToHost);
    if (Date.now() - last > (conn.open ? SILENCE : CONNECT_TIMEOUT)) fail('offline');
  }, PING_EVERY);

  handlers.onState('connecting');
  connect();
  return {
    send: (m) => { if (conn?.open) conn.send(m); },
    close() {
      closed = true;
      clearTimeout(retry);
      clearInterval(beat);
      const [c, p] = [conn, peer];
      conn = null;
      setTimeout(() => {
        c?.close();
        p?.destroy();
      }, 300);
    },
  };
}
