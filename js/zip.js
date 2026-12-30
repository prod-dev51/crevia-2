/* =============================================================================
 * Crevia 2.0 — pure-JS ZIP writer (store method, no compression)
 * -----------------------------------------------------------------------------
 * Zero libraries, zero CDN, zero paid APIs — builds a standard PKZIP archive
 * (local file headers + central directory + end-of-central-directory record)
 * entirely in the browser so the Data Export backup can bundle JSON / HTML /
 * TXT and the member's own media files into one .zip.
 *
 * Exposes: C2.zip.crc32(bytes) · C2.zip.toBytes(data) · C2.zip.build(files)
 *          C2.zip.blob(files)   — files: [{ name, data: string|Uint8Array, date? }]
 * ========================================================================== */
(function () {
  'use strict';

  var C2 = (window.C2 = window.C2 || {});

  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function toBytes(data) {
    if (data == null) return new Uint8Array(0);
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    var s = String(data);
    if (window.TextEncoder) return new TextEncoder().encode(s);
    var enc = unescape(encodeURIComponent(s));
    var out = new Uint8Array(enc.length);
    for (var i = 0; i < enc.length; i++) out[i] = enc.charCodeAt(i);
    return out;
  }

  function dosDateTime(d) {
    var y = d.getFullYear();
    if (y < 1980) y = 1980;
    return {
      time: ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() >> 1) & 31),
      date: (((y - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31)
    };
  }

  function build(files) {
    var list = Array.isArray(files) ? files : [];
    var chunks = [];
    var central = [];
    var offset = 0;
    var now = new Date();

    for (var i = 0; i < list.length; i++) {
      var f = list[i] || {};
      var name = toBytes(String(f.name || ('file-' + i)).replace(/^\/+/, ''));
      var data = toBytes(f.data);
      var crc = crc32(data);
      var dt = dosDateTime(f.date instanceof Date ? f.date : now);
      var size = data.length;

      var lh = new Uint8Array(30 + name.length);
      var lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);   // local file header signature PK\x03\x04
      lv.setUint16(4, 20, true);            // version needed to extract
      lv.setUint16(6, 0x0800, true);        // general purpose flags: UTF-8 names
      lv.setUint16(8, 0, true);             // compression method: 0 = store
      lv.setUint16(10, dt.time, true);
      lv.setUint16(12, dt.date, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);         // compressed size = size (stored)
      lv.setUint32(22, size, true);         // uncompressed size
      lv.setUint16(26, name.length, true);
      lv.setUint16(28, 0, true);            // extra field length
      lh.set(name, 30);
      chunks.push(lh);
      if (size) chunks.push(data);

      var ch = new Uint8Array(46 + name.length);
      var cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);    // central directory header signature
      cv.setUint16(4, 20, true);            // version made by
      cv.setUint16(6, 20, true);            // version needed
      cv.setUint16(8, 0x0800, true);        // flags
      cv.setUint16(10, 0, true);            // method: store
      cv.setUint16(12, dt.time, true);
      cv.setUint16(14, dt.date, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, name.length, true);
      cv.setUint16(30, 0, true);            // extra length
      cv.setUint16(32, 0, true);            // comment length
      cv.setUint16(34, 0, true);            // disk number start
      cv.setUint16(36, 0, true);            // internal attributes
      cv.setUint32(38, 0, true);            // external attributes
      cv.setUint32(42, offset, true);       // relative offset of local header
      ch.set(name, 46);
      central.push(ch);

      offset += lh.length + size;
    }

    var cdSize = 0;
    for (var c = 0; c < central.length; c++) cdSize += central[c].length;

    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);      // end of central directory signature
    ev.setUint16(4, 0, true);               // number of this disk
    ev.setUint16(6, 0, true);               // disk with start of central directory
    ev.setUint16(8, central.length, true);  // entries on this disk
    ev.setUint16(10, central.length, true); // total entries
    ev.setUint32(12, cdSize, true);         // size of central directory
    ev.setUint32(16, offset, true);         // offset of start of central directory
    ev.setUint16(20, 0, true);              // comment length

    var total = offset + cdSize + 22;
    var out = new Uint8Array(total);
    var p = 0;
    for (var a = 0; a < chunks.length; a++) { out.set(chunks[a], p); p += chunks[a].length; }
    for (var b = 0; b < central.length; b++) { out.set(central[b], p); p += central[b].length; }
    out.set(eocd, p);
    return out;
  }

  C2.zip = {
    crc32: crc32,
    toBytes: toBytes,
    build: build,
    blob: function (files) {
      return new Blob([build(files)], { type: 'application/zip' });
    }
  };
})();
