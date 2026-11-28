import net from 'node:net';

const AUTH = 3;
const COMMAND = 2;

/** Minimal client for the Source RCON protocol, as spoken by a Factorio server. One command at a time. */
export class Rcon {
  private buffer = Buffer.alloc(0);
  private nextId = 1;
  private pending?: { resolve: (p: { id: number; body: string }) => void; reject: (e: Error) => void };

  private constructor(private socket: net.Socket) {
    socket.on('data', (data) => this.receive(data));
    const fail = (e?: Error) => this.pending?.reject(e ?? new Error('RCON connection closed'));
    socket.on('error', fail);
    socket.on('close', () => fail());
  }

  static async connect(port: number, password: string, host = '127.0.0.1'): Promise<Rcon> {
    const socket = net.connect(port, host);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('error', reject);
    });
    const client = new Rcon(socket);
    const reply = await client.send(AUTH, password);
    if (reply.id === -1) throw new Error('RCON authentication failed');
    return client;
  }

  async command(text: string): Promise<string> {
    return (await this.send(COMMAND, text)).body;
  }

  close(): void {
    this.socket.destroy();
  }

  private send(type: number, text: string, timeoutMs = 20000): Promise<{ id: number; body: string }> {
    if (this.pending) throw new Error('an RCON command is already in flight');
    const body = Buffer.from(text, 'utf8');
    const packet = Buffer.alloc(14 + body.length); // size, id, type, body, two NULs
    packet.writeInt32LE(10 + body.length, 0);
    packet.writeInt32LE(this.nextId++, 4);
    packet.writeInt32LE(type, 8);
    body.copy(packet, 12);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.pending?.reject(new Error('RCON timeout')), timeoutMs);
      const settle = () => {
        clearTimeout(timer);
        this.pending = undefined;
      };
      this.pending = {
        resolve: (p) => (settle(), resolve(p)),
        reject: (e) => (settle(), reject(e))
      };
      this.socket.write(packet);
    });
  }

  private receive(data: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, data]);
    while (this.buffer.length >= 4 && this.buffer.length >= 4 + this.buffer.readInt32LE(0)) {
      const size = this.buffer.readInt32LE(0);
      const id = this.buffer.readInt32LE(4);
      const body = this.buffer.subarray(12, 4 + size - 2).toString('utf8');
      this.buffer = this.buffer.subarray(4 + size);
      this.pending?.resolve({ id, body });
    }
  }
}
