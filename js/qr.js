/* =============================================================================
 * Crevia 2.0 — Tiny pure-JS QR code generator (inline SVG, zero external API)
 * -----------------------------------------------------------------------------
 * · QR Code Model 2, byte mode, ECC level L, versions 1–10 (up to 271 bytes).
 * · 100% client-side, works offline, $0, no network request, no library.
 * · Exposes window.C2QR:
 *     encode(text)            → { version, size, mask, modules[][] }
 *     svg(text, opts)         → '<svg data-qr="1" …><path …/></svg>'
 *   opts: { border=4, dark='#111827', light='#ffffff', px=220, cls, label }
 * ========================================================================== */
(function () {
  'use strict';

  /* ECC level L tables (ISO/IEC 18004) for versions 1–10.
   * BLOCKS[v] = [[blockCount, dataCodewordsPerBlock], …], ECC[v] = EC codewords per block. */
  var ECC = { 1: 7, 2: 10, 3: 15, 4: 20, 5: 26, 6: 18, 7: 20, 8: 24, 9: 30, 10: 18 };
  var BLOCKS = {
    1: [[1, 19]], 2: [[1, 34]], 3: [[1, 55]], 4: [[1, 80]], 5: [[1, 108]],
    6: [[2, 68]], 7: [[2, 78]], 8: [[2, 97]], 9: [[2, 116]], 10: [[2, 68], [2, 69]]
  };
  var ALIGN = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30],
    6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50]
  };
  var MAX_VERSION = 10;

  function utf8Bytes(str) {
    var s = String(str == null ? '' : str);
    if (typeof TextEncoder !== 'undefined') {
      var enc = new TextEncoder().encode(s);
      var out = [];
      for (var i = 0; i < enc.length; i++) out.push(enc[i]);
      return out;
    }
    var bytes = [];
    var esc = unescape(encodeURIComponent(s));
    for (var j = 0; j < esc.length; j++) bytes.push(esc.charCodeAt(j));
    return bytes;
  }

  function dataCodewords(version) {
    var groups = BLOCKS[version], total = 0;
    for (var i = 0; i < groups.length; i++) total += groups[i][0] * groups[i][1];
    return total;
  }

  /* ---- GF(256) arithmetic (primitive polynomial 0x11D) ---- */
  function gfMul(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = ((z << 1) ^ ((z >>> 7) * 0x11D)) & 0xFF;
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }

  function rsGenerator(degree) {
    var poly = [1];
    var root = 1;
    for (var i = 0; i < degree; i++) {
      var next = new Array(poly.length + 1);
      for (var k = 0; k < next.length; k++) next[k] = 0;
      for (var j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], root);
      }
      poly = next;
      root = gfMul(root, 2);
    }
    return poly;
  }

  function rsRemainder(data, ecLen) {
    var gen = rsGenerator(ecLen);
    var rem = data.slice();
    for (var i = 0; i < ecLen; i++) rem.push(0);
    for (var p = 0; p < data.length; p++) {
      var factor = rem[p];
      if (factor !== 0) {
        for (var j = 0; j < gen.length; j++) rem[p + j] ^= gfMul(gen[j], factor);
      }
    }
    return rem.slice(data.length);
  }

  /* ---- bit buffer helpers ---- */
  function pushBits(bits, value, length) {
    for (var i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  }

  function chooseVersion(byteLen) {
    for (var v = 1; v <= MAX_VERSION; v++) {
      var countBits = v <= 9 ? 8 : 16;
      var cap = dataCodewords(v) * 8;
      if (4 + countBits + byteLen * 8 <= cap) return v;
    }
    return -1;
  }

  function makeCodewords(bytes, version) {
    var bits = [];
    pushBits(bits, 0x4, 4); // byte mode
    pushBits(bits, bytes.length, version <= 9 ? 8 : 16);
    for (var i = 0; i < bytes.length; i++) pushBits(bits, bytes[i], 8);
    var capBits = dataCodewords(version) * 8;
    var term = Math.min(4, capBits - bits.length);
    for (var t = 0; t < term; t++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    var codewords = [];
    for (var b = 0; b < bits.length; b += 8) {
      var val = 0;
      for (var k = 0; k < 8; k++) val = (val << 1) | bits[b + k];
      codewords.push(val);
    }
    var pad = [0xEC, 0x11], p = 0;
    while (codewords.length < dataCodewords(version)) { codewords.push(pad[p % 2]); p++; }

    // Split into RS blocks, compute EC and interleave (ISO/IEC 18004 §7.5)
    var groups = BLOCKS[version];
    var ecLen = ECC[version];
    var dataBlocks = [], ecBlocks = [], offset = 0, maxData = 0;
    for (var g = 0; g < groups.length; g++) {
      for (var n = 0; n < groups[g][0]; n++) {
        var block = codewords.slice(offset, offset + groups[g][1]);
        offset += groups[g][1];
        dataBlocks.push(block);
        ecBlocks.push(rsRemainder(block, ecLen));
        if (block.length > maxData) maxData = block.length;
      }
    }
    var out = [];
    for (var d = 0; d < maxData; d++) {
      for (var bi = 0; bi < dataBlocks.length; bi++) if (d < dataBlocks[bi].length) out.push(dataBlocks[bi][d]);
    }
    for (var e = 0; e < ecLen; e++) {
      for (var be = 0; be < ecBlocks.length; be++) out.push(ecBlocks[be][e]);
    }
    return out;
  }

  /* ---- matrix drawing ---- */
  function buildMatrix(version, codewords) {
    var size = 17 + 4 * version;
    var modules = [], isFunc = [];
    for (var y = 0; y < size; y++) {
      modules.push(new Array(size).fill(false));
      isFunc.push(new Array(size).fill(false));
    }
    function setFunc(x, y, dark) {
      if (x < 0 || y < 0 || x >= size || y >= size) return;
      modules[y][x] = !!dark;
      isFunc[y][x] = true;
    }

    // Finder patterns + separators
    function finder(cx, cy) {
      for (var dy = -4; dy <= 4; dy++) {
        for (var dx = -4; dx <= 4; dx++) {
          var xx = cx + dx, yy = cy + dy;
          if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
          var dist = Math.max(Math.abs(dx), Math.abs(dy));
          setFunc(xx, yy, dist !== 2 && dist !== 4);
        }
      }
    }
    finder(3, 3);
    finder(size - 4, 3);
    finder(3, size - 4);

    // Timing patterns (vertical column 6, horizontal row 6)
    for (var i = 0; i < size; i++) {
      if (!isFunc[i][6]) setFunc(6, i, i % 2 === 0);
    }
    for (var i3 = 0; i3 < size; i3++) {
      if (!isFunc[6][i3]) setFunc(i3, 6, i3 % 2 === 0);
    }

    // Alignment patterns
    var centers = ALIGN[version];
    for (var a = 0; a < centers.length; a++) {
      for (var b = 0; b < centers.length; b++) {
        var last = centers.length - 1;
        if ((a === 0 && b === 0) || (a === 0 && b === last) || (a === last && b === 0)) continue;
        var ax = centers[b], ay = centers[a];
        for (var dy2 = -2; dy2 <= 2; dy2++) {
          for (var dx2 = -2; dx2 <= 2; dx2++) {
            setFunc(ax + dx2, ay + dy2, Math.max(Math.abs(dx2), Math.abs(dy2)) !== 1);
          }
        }
      }
    }

    // Reserve format info areas (mask 0 placeholder) + dark module
    drawFormat(0);
    // Version information (v ≥ 7)
    if (version >= 7) {
      var rem = version;
      for (var k = 0; k < 12; k++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
      var vbits = (version << 12) | (rem & 0xFFF);
      for (var vi = 0; vi < 18; vi++) {
        var bit = (vbits >>> vi) & 1;
        var cx = size - 11 + (vi % 3);
        var cy = Math.floor(vi / 3);
        setFunc(cx, cy, bit === 1);
        setFunc(cy, cx, bit === 1);
      }
    }

    // Data placement (zigzag from bottom-right, two columns at a time)
    var bitIndex = 0;
    var totalBits = codewords.length * 8;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        for (var j = 0; j < 2; j++) {
          var x = right - j;
          var upward = ((right + 1) & 2) === 0;
          var yy2 = upward ? size - 1 - vert : vert;
          if (!isFunc[yy2][x] && bitIndex < totalBits) {
            modules[yy2][x] = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) === 1;
            bitIndex++;
          }
        }
      }
    }
    // Remainder bits stay light (false) — already the default.

    // Try all 8 masks, keep the lowest penalty
    var best = null, bestMask = 0, bestScore = Infinity;
    for (var m = 0; m < 8; m++) {
      var cand = [];
      for (var cy2 = 0; cy2 < size; cy2++) {
        var row = [];
        for (var cx2 = 0; cx2 < size; cx2++) {
          var v = modules[cy2][cx2];
          if (!isFunc[cy2][cx2] && maskApplies(m, cx2, cy2)) v = !v;
          row.push(v);
        }
        cand.push(row);
      }
      var sc = (function () {
        writeFormat(cand, m);
        return penalty(cand, size);
      })();
      if (sc < bestScore) { bestScore = sc; best = cand; bestMask = m; }
    }

    // Write the format info for the chosen mask into the final matrix
    writeFormat(best, bestMask);
    best[size - 8][8] = true; // always-dark module

    return { version: version, size: size, mask: bestMask, modules: best };

    function writeFormat(mat, mask) {
      var fmt = formatBits(mask);
      var p1 = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
      var i2;
      for (i2 = 0; i2 < 15; i2++) {
        mat[p1[i2][1]][p1[i2][0]] = ((fmt >>> i2) & 1) === 1;
      }
      for (i2 = 0; i2 < 8; i2++) mat[8][size - 1 - i2] = ((fmt >>> i2) & 1) === 1;
      for (i2 = 8; i2 < 15; i2++) mat[size - 15 + i2][8] = ((fmt >>> i2) & 1) === 1;
      mat[size - 8][8] = true;
    }

    function drawFormat(mask) {
      var f = formatBits(mask);
      var p1 = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
      for (var q = 0; q < 15; q++) setFunc(p1[q][0], p1[q][1], ((f >>> q) & 1) === 1);
      for (var q2 = 0; q2 < 8; q2++) setFunc(size - 1 - q2, 8, ((f >>> q2) & 1) === 1);
      for (var q3 = 8; q3 < 15; q3++) setFunc(8, size - 15 + q3, ((f >>> q3) & 1) === 1);
      setFunc(8, size - 8, true);
    }
  }

  function formatBits(mask) {
    var data = (1 << 3) | mask; // ECC level L = 01
    var rem = data;
    for (var i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    return ((data << 10) | (rem & 0x3FF)) ^ 0x5412;
  }

  function maskApplies(mask, x, y) {
    switch (mask) {
      case 0: return (x + y) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (x + y) % 3 === 0;
      case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
      case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
      case 6: return ((((x * y) % 2) + ((x * y) % 3)) % 2) === 0;
      case 7: return ((((x + y) % 2) + ((x * y) % 3)) % 2) === 0;
    }
    return false;
  }

  function penalty(m, size) {
    var score = 0, x, y;
    for (y = 0; y < size; y++) {
      var runColor = false, runX = 0;
      for (x = 0; x < size; x++) {
        if (m[y][x] === runColor) {
          runX++;
          if (runX === 5) score += 3; else if (runX > 5) score++;
        } else { runColor = m[y][x]; runX = 1; }
      }
    }
    for (x = 0; x < size; x++) {
      var rc2 = false, runY = 0;
      for (y = 0; y < size; y++) {
        if (m[y][x] === rc2) {
          runY++;
          if (runY === 5) score += 3; else if (runY > 5) score++;
        } else { rc2 = m[y][x]; runY = 1; }
      }
    }
    for (y = 0; y < size - 1; y++) {
      for (x = 0; x < size - 1; x++) {
        var c = m[y][x];
        if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) score += 3;
      }
    }
    var p1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    var p2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    function lineMatches(getter) {
      var count = 0;
      for (var i = 0; i <= size - 11; i++) {
        var ok1 = true, ok2 = true;
        for (var k = 0; k < 11; k++) {
          var v = getter(i + k) ? 1 : 0;
          if (v !== p1[k]) ok1 = false;
          if (v !== p2[k]) ok2 = false;
          if (!ok1 && !ok2) break;
        }
        if (ok1) count++;
        if (ok2) count++;
      }
      return count;
    }
    for (y = 0; y < size; y++) {
      (function (yy) { score += 40 * lineMatches(function (i) { return m[yy][i]; }); })(y);
      (function (xx) { score += 40 * lineMatches(function (i) { return m[i][xx]; }); })(y);
    }
    var dark = 0;
    for (y = 0; y < size; y++) for (x = 0; x < size; x++) if (m[y][x]) dark++;
    var total = size * size;
    var k2 = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
    if (k2 > 0) score += k2 * 10;
    return score;
  }

  function encode(text) {
    var bytes = utf8Bytes(text);
    var version = chooseVersion(bytes.length);
    if (version < 0) throw new Error('qr_data_too_long');
    var codewords = makeCodewords(bytes, version);
    return buildMatrix(version, codewords);
  }

  function xmlEsc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function svg(text, opts) {
    opts = opts || {};
    var qr = encode(text);
    var border = opts.border == null ? 4 : opts.border;
    var n = qr.size + border * 2;
    var px = opts.px || 220;
    var dark = opts.dark || '#111827';
    var light = opts.light || '#ffffff';
    var d = '', darkCount = 0;
    for (var y = 0; y < qr.size; y++) {
      for (var x = 0; x < qr.size; x++) {
        if (qr.modules[y][x]) {
          d += 'M' + (x + border) + ',' + (y + border) + 'h1v1h-1z';
          darkCount++;
        }
      }
    }
    return '<svg class="qr-svg' + (opts.cls ? ' ' + opts.cls : '') + '" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + n + ' ' + n + '" width="' + px + '" height="' + px + '"' +
      ' shape-rendering="crispEdges" role="img" aria-label="' + xmlEsc(opts.label || 'QR code') + '" data-qr="1" data-qr-url="' + xmlEsc(text) + '"' +
      ' data-qr-version="' + qr.version + '" data-qr-size="' + qr.size + '" data-qr-mask="' + qr.mask + '" data-qr-modules="' + darkCount + '" data-qr-ecc="L">' +
      '<rect width="' + n + '" height="' + n + '" fill="' + xmlEsc(light) + '"/>' +
      '<path fill="' + xmlEsc(dark) + '" d="' + d + '"/></svg>';
  }

  window.C2QR = { encode: encode, svg: svg, maxVersion: MAX_VERSION };
})();
