// A small T3 Code server for the browser checks. It listens on 127.0.0.1 only, on a port that is free, and answers the
// requests that the studio sends when it connects. A check changes threads and streams text, and reads what was sent.
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";

const HANDSHAKE = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

/** One message in one WebSocket frame. A server sends without a mask. */
function encodeFrame(text) {
  const data = Buffer.from(text);
  const head = data.length < 126 ? Buffer.from([0x81, data.length]) : Buffer.alloc(data.length < 65536 ? 4 : 10);
  if (head.length > 2) {
    head[0] = 0x81;
    head[1] = head.length === 4 ? 126 : 127;
    if (head.length === 4) head.writeUInt16BE(data.length, 2);
    else head.writeBigUInt64BE(BigInt(data.length), 2);
  }
  return Buffer.concat([head, data]);
}

/** Takes whole frames from the front of the buffer. Browsers always mask what they send. */
function* decodeFrames(state) {
  for (;;) {
    const { rest } = state;
    if (rest.length < 6) return;
    const short = rest[1] & 0x7f;
    const start = short === 126 ? 4 : short === 127 ? 10 : 2;
    if (rest.length < start + 4) return;
    const size = short === 126 ? rest.readUInt16BE(2) : short === 127 ? Number(rest.readBigUInt64BE(2)) : short;
    const end = start + 4 + size;
    if (rest.length < end) return;
    const mask = rest.subarray(start, start + 4);
    const data = Buffer.from(rest.subarray(start + 4, end));
    for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];
    state.rest = rest.subarray(end);
    yield { final: Boolean(rest[0] & 0x80), type: rest[0] & 0x0f, data };
  }
}

/** Starts a server with these projects and threads, in the shape of `orchestration.subscribeShell`. */
export async function startT3({ name, projects, threads, messages = {}, checkpoints = [] }) {
  const sent = []; // every frame the studio sent, in order
  const waiting = new Set();
  const shell = new Map(threads.map((thread) => [thread.id, thread]));
  const known = [...projects];
  const sockets = new Set();
  let connection = null; // the newest one, which gets the updates
  let connections = 0;

  const send = (frame) => connection?.socket.write(encodeFrame(JSON.stringify(frame)));
  const chunk = (requestId, ...values) => send({ _tag: "Chunk", requestId, values });
  const succeed = (requestId, value) => send({ _tag: "Exit", requestId, exit: { _tag: "Success", value } });
  const streamOf = (tag, match = () => true) => {
    const id = [...(connection?.streams ?? [])].find(([, request]) => request.tag === tag && match(request.payload))?.[0];
    if (!id) throw new Error(`${name}: the studio has no open ${tag}`);
    return id;
  };

  const answers = {
    "orchestration.subscribeShell": (id) =>
      chunk(id, { kind: "snapshot", snapshot: { projects: known, threads: [...shell.values()] } }),
    "orchestration.subscribeThread": (id, { threadId }) =>
      chunk(id, { kind: "snapshot", projection: { messages: messages[threadId] ?? [], checkpoints }, hasMoreHistory: false }),
    "scheduledTasks.subscribe": (id) => chunk(id, { tasks: [] }),
    "server.getConfig": (id) => succeed(id, { hostname: name, providers: [] }),
    "orchestration.getThreadFamily": (id, { threadId }) => succeed(id, { threads: [shell.get(threadId)].filter(Boolean) })
  };

  const receive = (frame) => {
    sent.push(frame);
    if (frame._tag === "Request") {
      if (/subscribe/i.test(frame.tag)) connection.streams.set(frame.id, frame);
      if (answers[frame.tag]) answers[frame.tag](frame.id, frame.payload);
      else succeed(frame.id, {});
    } else if (frame._tag === "Interrupt") connection.streams.delete(frame.requestId);
    for (const check of [...waiting]) check(frame);
  };

  const server = createServer((_request, response) => response.writeHead(404).end());
  server.on("upgrade", (request, socket) => {
    const url = new URL(request.url, "http://127.0.0.1");
    if (url.pathname !== "/ws" || url.searchParams.get("orchestrationProtocol") !== "2") {
      socket.end("HTTP/1.1 426 Upgrade Required\r\n\r\n");
      return;
    }
    const accept = createHash("sha1").update(request.headers["sec-websocket-key"] + HANDSHAKE).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const own = { socket, streams: new Map() };
    connection = own;
    sockets.add(socket);
    connections++;
    const state = { rest: Buffer.alloc(0) };
    let message = [];
    socket.on("error", () => {});
    socket.on("close", () => {
      sockets.delete(socket);
      if (connection === own) connection = null;
    });
    socket.on("data", (data) => {
      state.rest = Buffer.concat([state.rest, data]);
      for (const { final, type, data: part } of decodeFrames(state)) {
        if (type === 8) return socket.end(Buffer.from([0x88, 0]));
        if (type > 2) continue;
        message.push(part);
        if (!final) continue;
        const text = Buffer.concat(message).toString();
        message = [];
        receive(JSON.parse(text));
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  /** What changes in the shell, all in one message, so that the studio sees it as one change. */
  const change = (...items) => {
    for (const item of items) {
      if (item.kind === "thread.updated") shell.set(item.thread.id, item.thread);
      else if (item.kind === "thread.patched") shell.set(item.threadId, { ...shell.get(item.threadId), ...item.patch });
      else if (item.kind === "thread.removed") shell.delete(item.threadId);
      else if (item.kind === "project.updated") known.push(item.project);
      else if (item.kind === "project.removed") known.splice(known.findIndex(({ id }) => id === item.projectId), 1);
    }
    chunk(streamOf("orchestration.subscribeShell"), ...items);
  };

  return {
    name, sent, change,
    url: `ws://127.0.0.1:${server.address().port}/ws`,
    patch: (threadId, patch) => change({ kind: "thread.patched", threadId, patch }),
    /** Adds text to a message of an open thread, the way an answer arrives while it is written. */
    stream(threadId, id, text) {
      const message = messages[threadId].find((entry) => entry.id === id);
      const offset = message.text.length;
      message.text += text;
      const requestId = streamOf("orchestration.subscribeThread", (payload) => payload.threadId === threadId);
      chunk(requestId, { kind: "text-delta", target: "message", id, offset, chunk: text });
    },
    /** Another version of a checkpoint of an open thread. */
    checkpoint(threadId, payload) {
      const requestId = streamOf("orchestration.subscribeThread", (open) => open.threadId === threadId);
      chunk(requestId, { kind: "event", event: { type: "checkpoint.captured", threadId, payload } });
    },
    /** The commands that the studio dispatched, such as an answer to a request. */
    commands: (type) => sent.filter((frame) => frame.tag === "orchestration.dispatchCommand" && frame.payload.type === type)
      .map((frame) => frame.payload),
    connections: () => connections,
    /** Resolves when the studio has closed every connection to this server. */
    left: () => Promise.all([...sockets].map((socket) => once(socket, "close", { signal: AbortSignal.timeout(6000) }))),
    /** Resolves with the first frame that matches, also when it came earlier, but not before the frame number `from`. */
    seen(match, what, from = 0) {
      const earlier = sent.slice(from).find(match);
      if (earlier) return Promise.resolve(earlier);
      return new Promise((resolve, reject) => {
        const done = (settle, value) => {
          clearTimeout(timer);
          waiting.delete(check);
          settle(value);
        };
        const check = (frame) => match(frame) && done(resolve, frame);
        const timer = setTimeout(() => done(reject, new Error(`${name}: the studio never sent ${what}`)), 6000);
        waiting.add(check);
      });
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      server.close();
      server.closeAllConnections();
      await once(server, "close");
    }
  };
}
