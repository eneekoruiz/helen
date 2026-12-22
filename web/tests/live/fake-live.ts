/** A Live API in memory: just enough WebSocket (RFC 6455, server side, no extensions) to speak its protocol. */
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { Duplex } from 'node:stream';

function frame(opcode: number, payload: Buffer): Buffer {
  const length = payload.length;
  const head = length < 126 ? Buffer.from([0x80 | opcode, length]) : Buffer.alloc(length < 65536 ? 4 : 10);
  if (length >= 126) {
    head[0] = 0x80 | opcode;
    if (length < 65536) {
      head[1] = 126;
      head.writeUInt16BE(length, 2);
    } else {
      head[1] = 127;
      head.writeBigUInt64BE(BigInt(length), 2);
    }
  }
  return Buffer.concat([head, payload]);
}

export class FakeConnection {
  readonly received: any[] = [];
  private buffer = Buffer.alloc(0);
  private readonly socket: Duplex;
  private readonly seen: (message: any) => void;

  constructor(socket: Duplex, seen: (message: any, from: FakeConnection) => void) {
    this.socket = socket;
    this.seen = (message) => seen(message, this);
    socket.on('data', (data) => this.read(data));
    socket.on('error', () => {});
  }

  /** The real one sends its JSON in binary frames. */
  send(message: object): void {
    if (!this.socket.destroyed) this.socket.write(frame(2, Buffer.from(JSON.stringify(message))));
  }

  drop(): void {
    this.socket.destroy();
  }

  private read(data: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, data]);
    for (;;) {
      if (this.buffer.length < 2) return;
      const opcode = this.buffer[0]! & 0x0f;
      let length = this.buffer[1]! & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        length = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }
      // Everything a client sends is masked.
      if (this.buffer.length < offset + 4 + length) return;
      const mask = this.buffer.subarray(offset, offset + 4);
      const payload = Buffer.from(this.buffer.subarray(offset + 4, offset + 4 + length));
      for (let i = 0; i < payload.length; i += 1) payload[i]! ^= mask[i % 4]!;
      this.buffer = this.buffer.subarray(offset + 4 + length);
      if (opcode === 8) {
        this.socket.end(frame(8, payload));
        return;
      }
      if (opcode === 1 || opcode === 2) {
        const message = JSON.parse(payload.toString('utf8'));
        this.received.push(message);
        this.seen(message);
      }
    }
  }
}

export async function fakeLive(onMessage: (message: any, from: FakeConnection) => void = () => {}) {
  const connections: FakeConnection[] = [];
  const sockets = new Set<Duplex>();
  const server = createServer();
  server.on('upgrade', (req, socket) => {
    const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sockets.add(socket);
    connections.push(
      new FakeConnection(socket, (message, from) => {
        if (message.setup) from.send({ setupComplete: {} });
        onMessage(message, from);
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  return {
    url: `ws://127.0.0.1:${port}/`,
    connections,
    server,
    close: () => {
      for (const socket of sockets) socket.destroy();
      server.close();
    },
  };
}
