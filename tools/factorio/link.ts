import dgram from 'node:dgram';
import { EventEmitter } from 'node:events';
import { DEFAULT_GAME_PORT, FromGame, ToGame } from '../../src/core/live.js';

/** Largest piece of a message sent to the game: bigger packets can be dropped by its socket. */
const PART = 3500;
/** Parts sent per burst: the game buffers 256 kB between two of its ticks. */
const BURST = 16;

export interface LinkOptions {
  gamePort?: number;
  heartbeatMs?: number;
}

/** Splits a message into "CNS1 <id> <part> <parts> <bytes>" packets. */
export function packets(id: number, message: unknown, size = PART): Buffer[] {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  const parts = Math.max(1, Math.ceil(body.length / size));
  return Array.from({ length: parts }, (_, i) => Buffer.concat([Buffer.from(`CNS1 ${id} ${i + 1} ${parts} `), body.subarray(i * size, (i + 1) * size)]));
}

/** Puts incoming packets back together. */
export class Assembler {
  private pending = new Map<number, { got: number; data: Buffer[] }>();

  add(packet: Buffer): unknown | undefined {
    const head = /^CNS1 (\d+) (\d+) (\d+) /.exec(packet.subarray(0, 48).toString('latin1'));
    if (!head) return undefined;
    const [id, part, parts] = [Number(head[1]), Number(head[2]), Number(head[3])];
    if (part < 1 || part > parts || parts > 5000) return undefined;
    let m = this.pending.get(id);
    if (!m || m.data.length !== parts) this.pending.set(id, (m = { got: 0, data: new Array(parts) }));
    if (!m.data[part - 1]) {
      m.data[part - 1] = packet.subarray(head[0].length);
      m.got++;
    }
    // a lost packet must not keep old messages forever
    for (const old of this.pending.keys()) if (old < id - 20) this.pending.delete(old);
    if (m.got < parts) return undefined;
    this.pending.delete(id);
    try {
      return JSON.parse(Buffer.concat(m.data).toString('utf8'));
    } catch {
      return undefined;
    }
  }
}

/**
 * The relay's end of the live bridge: a UDP socket on this computer talking to the game started
 * with `--enable-lua-udp <port>`. Emits "message" (from the game) and "online" (boolean).
 */
export class GameLink extends EventEmitter {
  readonly gamePort: number;
  online = false;
  private socket?: dgram.Socket;
  private heartbeat?: NodeJS.Timeout;
  private assembler = new Assembler();
  private nextId = 1;
  private lastHeard = 0;
  private speed = 1;
  private queue = Promise.resolve();

  constructor(private options: LinkOptions = {}) {
    super();
    this.gamePort = options.gamePort ?? DEFAULT_GAME_PORT;
  }

  /** The local port the game answers to. */
  get port(): number | undefined {
    return this.socket?.address().port;
  }

  async start(): Promise<void> {
    if (this.socket) return;
    const socket = dgram.createSocket('udp4');
    this.socket = socket;
    socket.on('message', (data, from) => {
      if (from.address !== '127.0.0.1' || from.port !== this.gamePort) return;
      const message = this.assembler.add(data) as FromGame | undefined;
      if (!message) return;
      this.lastHeard = Date.now();
      if (message.t === 'status') this.speed = message.speed;
      this.setOnline(true);
      this.emit('message', message);
    });
    socket.on('error', () => this.setOnline(false));
    await new Promise<void>((resolve) => socket.bind(0, '127.0.0.1', resolve));
    socket.setRecvBufferSize(4 * 1024 * 1024);
    const interval = this.options.heartbeatMs ?? 1000;
    const beat = () => {
      // a slowed game answers less often
      if (Date.now() - this.lastHeard > (3 * interval) / Math.max(0.05, this.speed)) this.setOnline(false);
      this.send({ t: 'hello' });
    };
    this.heartbeat = setInterval(beat, interval);
    beat();
  }

  /** Messages are delivered in order; long ones are paced to what the game can buffer. */
  send(message: ToGame | { t: 'hello' }): Promise<void> {
    const list = packets(this.nextId++, message);
    const deliver = async () => {
      for (let i = 0; i < list.length; i++) {
        if (i > 0 && i % BURST === 0) await new Promise((r) => setTimeout(r, 40 / Math.max(0.01, this.speed)));
        this.socket?.send(list[i], this.gamePort, '127.0.0.1');
      }
    };
    // a short message (the heartbeat above all) need not wait for a long transfer
    if (list.length === 1) return deliver();
    return (this.queue = this.queue.then(deliver));
  }

  stop(): void {
    clearInterval(this.heartbeat);
    this.socket?.close();
    this.socket = undefined;
    this.setOnline(false);
  }

  private setOnline(online: boolean) {
    if (online === this.online) return;
    this.online = online;
    this.emit('online', online);
  }
}
