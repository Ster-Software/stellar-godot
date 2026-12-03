// Godot's binary Variant format (core/io/marshalls.cpp), as far as the remote debugger needs it: a message between
// the game and the debugger is an Array [name, thread id, data], sent with its byte length in front. Encodes nil,
// bools, ints, floats, strings, Vector2i, arrays and PackedByteArrays; decodes those plus dictionaries, the other
// packed arrays and vectors, and skips what it doesn't know only at the end of a message.

export const TYPES = Object.freeze({
  NIL: 0, BOOL: 1, INT: 2, FLOAT: 3, STRING: 4, VECTOR2: 5, VECTOR2I: 6, RECT2: 7, RECT2I: 8, VECTOR3: 9, VECTOR3I: 10,
  COLOR: 20, STRING_NAME: 21, NODE_PATH: 22, DICTIONARY: 27, ARRAY: 28, PACKED_BYTE_ARRAY: 29, PACKED_INT32_ARRAY: 30,
  PACKED_INT64_ARRAY: 31, PACKED_FLOAT32_ARRAY: 32, PACKED_FLOAT64_ARRAY: 33, PACKED_STRING_ARRAY: 34,
});
const FLAG_64 = 1 << 16;
const TYPE_MASK = 0xff;

/** A Vector2i to encode ({ x, y } alone would be a Dictionary). */
export class Vector2i {
  constructor(x, y) {
    this.x = Math.trunc(x);
    this.y = Math.trunc(y);
  }
}

const pad4 = (n) => (4 - (n % 4)) % 4;
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };

function encodeString(text) {
  const bytes = Buffer.from(String(text), 'utf8');
  return Buffer.concat([u32(bytes.length), bytes, Buffer.alloc(pad4(bytes.length))]);
}

/** `value` as Godot's Variant bytes. */
export function encode(value) {
  if (value === null || value === undefined) return u32(TYPES.NIL);
  if (typeof value === 'boolean') return Buffer.concat([u32(TYPES.BOOL), u32(value ? 1 : 0)]);
  if (typeof value === 'bigint' || (typeof value === 'number' && Number.isInteger(value))) {
    const big = BigInt(value);
    if (big >= -(2n ** 31n) && big < 2n ** 31n) {
      const b = Buffer.alloc(4);
      b.writeInt32LE(Number(big));
      return Buffer.concat([u32(TYPES.INT), b]);
    }
    const b = Buffer.alloc(8);
    b.writeBigInt64LE(big);
    return Buffer.concat([u32(TYPES.INT | FLAG_64), b]);
  }
  if (typeof value === 'number') {
    const b = Buffer.alloc(8);
    b.writeDoubleLE(value);
    return Buffer.concat([u32(TYPES.FLOAT | FLAG_64), b]);
  }
  if (typeof value === 'string') return Buffer.concat([u32(TYPES.STRING), encodeString(value)]);
  if (value instanceof Vector2i) {
    const b = Buffer.alloc(8);
    b.writeInt32LE(value.x);
    b.writeInt32LE(value.y, 4);
    return Buffer.concat([u32(TYPES.VECTOR2I), b]);
  }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    const bytes = Buffer.from(value);
    return Buffer.concat([u32(TYPES.PACKED_BYTE_ARRAY), u32(bytes.length), bytes, Buffer.alloc(pad4(bytes.length))]);
  }
  if (Array.isArray(value)) return Buffer.concat([u32(TYPES.ARRAY), u32(value.length), ...value.map(encode)]);
  throw new TypeError(`Kan ${typeof value} niet naar een Godot-Variant omzetten.`);
}

class Reader {
  constructor(buffer) {
    this.b = buffer;
    this.at = 0;
  }

  need(n) {
    if (this.at + n > this.b.length) throw new RangeError('Variant is afgekapt.');
  }

  u32() { this.need(4); const v = this.b.readUInt32LE(this.at); this.at += 4; return v; }

  i32() { this.need(4); const v = this.b.readInt32LE(this.at); this.at += 4; return v; }

  f32() { this.need(4); const v = this.b.readFloatLE(this.at); this.at += 4; return v; }

  f64() { this.need(8); const v = this.b.readDoubleLE(this.at); this.at += 8; return v; }

  i64() { this.need(8); const v = this.b.readBigInt64LE(this.at); this.at += 8; return v; }

  real(wide) { return wide ? this.f64() : this.f32(); }

  string() {
    const length = this.u32();
    this.need(length);
    const text = this.b.toString('utf8', this.at, this.at + length);
    this.at += length + pad4(length);
    return text;
  }

  bytes(length) {
    this.need(length);
    const out = Buffer.from(this.b.subarray(this.at, this.at + length));
    this.at += length + pad4(length);
    return out;
  }
}

const toNumber = (big) => (big >= BigInt(Number.MIN_SAFE_INTEGER) && big <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(big) : big);

function list(r, count, read) {
  return Array.from({ length: count }, read);
}

function read(r) {
  const header = r.u32();
  const type = header & TYPE_MASK;
  const wide = Boolean(header & FLAG_64);
  switch (type) {
    case TYPES.NIL: return null;
    case TYPES.BOOL: return r.u32() !== 0;
    case TYPES.INT: return wide ? toNumber(r.i64()) : r.i32();
    case TYPES.FLOAT: return wide ? r.f64() : r.f32();
    case TYPES.STRING: case TYPES.STRING_NAME: return r.string();
    case TYPES.VECTOR2: return { x: r.real(wide), y: r.real(wide) };
    case TYPES.VECTOR2I: return { x: r.i32(), y: r.i32() };
    case TYPES.RECT2: return { x: r.real(wide), y: r.real(wide), width: r.real(wide), height: r.real(wide) };
    case TYPES.RECT2I: return { x: r.i32(), y: r.i32(), width: r.i32(), height: r.i32() };
    case TYPES.VECTOR3: return { x: r.real(wide), y: r.real(wide), z: r.real(wide) };
    case TYPES.VECTOR3I: return { x: r.i32(), y: r.i32(), z: r.i32() };
    case TYPES.COLOR: return { r: r.f32(), g: r.f32(), b: r.f32(), a: r.f32() };
    case TYPES.DICTIONARY: {
      const count = r.u32() & 0x7fffffff;
      return Object.fromEntries(list(r, count, () => [String(read(r)), read(r)]));
    }
    case TYPES.ARRAY: return list(r, r.u32() & 0x7fffffff, () => read(r));
    case TYPES.PACKED_BYTE_ARRAY: return r.bytes(r.u32());
    case TYPES.PACKED_INT32_ARRAY: return list(r, r.u32(), () => r.i32());
    case TYPES.PACKED_INT64_ARRAY: return list(r, r.u32(), () => toNumber(r.i64()));
    case TYPES.PACKED_FLOAT32_ARRAY: return list(r, r.u32(), () => r.f32());
    case TYPES.PACKED_FLOAT64_ARRAY: return list(r, r.u32(), () => r.f64());
    case TYPES.PACKED_STRING_ARRAY: return list(r, r.u32(), () => r.string());
    default: throw new TypeError(`Onbekend Variant-type ${type}.`);
  }
}

/** The value Godot's bytes hold. */
export function decode(buffer) {
  return read(new Reader(buffer));
}

/**
 * A debugger message's name and thread id, and its data when every part of it decodes (else null: a message of the
 * engine's own with types this file doesn't read, which the extension only needs the name of).
 */
export function decodeMessage(buffer) {
  const r = new Reader(buffer);
  if ((r.u32() & TYPE_MASK) !== TYPES.ARRAY) throw new TypeError('Een debugbericht is een Array.');
  const count = r.u32() & 0x7fffffff;
  if (count < 2) throw new TypeError('Een debugbericht heeft een naam en een thread.');
  const name = read(r);
  const thread = read(r);
  let data = null;
  if (count > 2) {
    try {
      data = read(r);
    } catch {
      data = null;
    }
  }
  return { name: String(name), thread, data };
}

/** A message for the game: [name, thread, data] with its length in front, as RemoteDebuggerPeerTCP reads it. */
export function encodeMessage(name, data = [], thread = 1) {
  const body = encode([name, thread, data]);
  return Buffer.concat([u32(body.length), body]);
}

/** Splits the bytes from the game into messages (each `onMessage(Buffer)`), whatever pieces they arrive in. */
export function messageSplitter(onMessage) {
  let pending = Buffer.alloc(0);
  return (chunk) => {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    while (pending.length >= 4) {
      const length = pending.readUInt32LE(0);
      if (pending.length < 4 + length) break;
      onMessage(pending.subarray(4, 4 + length));
      pending = pending.subarray(4 + length);
    }
  };
}
