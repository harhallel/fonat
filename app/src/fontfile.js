'use strict';
const fs = require('fs');

const u32 = (b, o) => b.readUInt32BE(o);
const u16 = (b, o) => b.readUInt16BE(o);
const tagAt = (b, o) => b.toString('latin1', o, o + 4);

function swap16decode(buf) {
  const b = Buffer.from(buf);
  if (b.length % 2) return b.toString('utf16le');
  b.swap16();
  return b.toString('utf16le');
}

class FontFile {
  constructor(path) {
    this.path = path;
    this.fd = fs.openSync(path, 'r');
    this.size = fs.fstatSync(this.fd).size;
    this.head = this.read(0, Math.min(4096, this.size));
  }
  read(offset, length) {
    const len = Math.max(0, Math.min(length, this.size - offset));
    const buf = Buffer.allocUnsafe(Math.max(0, len));
    if (len > 0) fs.readSync(this.fd, buf, 0, len, offset);
    return buf;
  }
  close() { try { fs.closeSync(this.fd); } catch (e) {} }

  get isCollection() { return this.head.length >= 12 && tagAt(this.head, 0) === 'ttcf'; }

  faceOffsets() {
    if (!this.isCollection) return [0];
    const n = u32(this.head, 8);
    if (!n || n > 64) return [0];
    const h = 12 + n * 4 <= this.head.length ? this.head : this.read(0, 12 + n * 4);
    const out = [];
    for (let i = 0; i < n; i++) out.push(u32(h, 12 + i * 4));
    return out;
  }

  tables(faceOffset) {
    const hdr = this.read(faceOffset, 12);
    if (hdr.length < 12) return {};
    const numTables = u16(hdr, 4);
    if (!numTables || numTables > 512) return {};
    const dir = this.read(faceOffset, 12 + numTables * 16);
    const out = {};
    for (let i = 0; i < numTables; i++) {
      const rec = 12 + i * 16;
      if (rec + 16 > dir.length) break;
      const tag = tagAt(dir, rec);
      const off = u32(dir, rec + 8);
      const len = u32(dir, rec + 12);
      if (off + len <= this.size) out[tag] = { off, len };
    }
    return out;
  }

  tableData(t) { return t ? this.read(t.off, Math.min(t.len, 8 * 1024 * 1024)) : null; }
}

function parseNameTable(buf) {
  const names = {};
  const localized = [];
  if (!buf || buf.length < 6) return { names, localized };
  const count = u16(buf, 2);
  const strOff = u16(buf, 4);
  for (let i = 0; i < count; i++) {
    const o = 6 + i * 12;
    if (o + 12 > buf.length) break;
    const platform = u16(buf, o), lang = u16(buf, o + 4);
    const nameID = u16(buf, o + 6), len = u16(buf, o + 8), off = u16(buf, o + 10);
    const start = strOff + off;
    if (start + len > buf.length) continue;
    const raw = buf.subarray(start, start + len);
    let text = (platform === 3 || platform === 0) ? swap16decode(raw) : raw.toString('latin1');
    text = text.replace(/\u0000/g, '').trim();
    if (!text) continue;
    const english = platform === 3 && (lang === 0x409 || lang === 0x0);
    if (english) names[nameID] = text;
    else if (!names[nameID] && (platform === 0 || platform === 1)) names[nameID] = text;
    if (platform === 3 && lang !== 0x409 && lang !== 0) localized.push(text);
  }
  return { names, localized };
}

module.exports = { FontFile, parseNameTable, swap16decode, u16, u32, tagAt };
