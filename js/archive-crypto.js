/* =============================================================================
 * Crevia 2.0 — archive-crypto.js  (023 · local archive encryption utility)
 * -----------------------------------------------------------------------------
 * Client-side only, $0, zero external libraries: browser Web Crypto API.
 *   - AES-GCM-256
 *   - PBKDF2-SHA256, 210,000 iterations, 16-byte random salt, 12-byte random IV
 *
 * The passphrase is typed by the admin in their own browser and NEVER sent to
 * the server, stored in the database or written to logs. Only the metadata
 * (algorithm / iterations / salt / iv / ciphertext hash) is registered through
 * admin_ai_archive_record_encrypted() — never the key or the passphrase.
 * ========================================================================== */
(function () {
  'use strict';

  var FORMAT = 'crevia-archive-enc-v1';
  var ALG = 'AES-GCM-256';
  var KDF = 'PBKDF2-SHA256';
  var ITERATIONS = 210000;
  var SALT_BYTES = 16;
  var IV_BYTES = 12;

  function cryptoApi() {
    try { return (window.crypto && window.crypto.subtle) ? window.crypto : null; } catch (e) { return null; }
  }

  function isSupported() {
    var c = cryptoApi();
    return !!(c && c.subtle && typeof c.subtle.importKey === 'function' && typeof TextEncoder !== 'undefined');
  }

  function toBytes(str) { return new TextEncoder().encode(str); }

  function toB64(buf) {
    var bytes = new Uint8Array(buf);
    var chunk = 0x8000;
    var parts = [];
    for (var i = 0; i < bytes.length; i += chunk) {
      parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunk)));
    }
    return btoa(parts.join(''));
  }

  function fromB64(b64) {
    var bin = atob(String(b64 || ''));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function toHex(buf) {
    var b = new Uint8Array(buf);
    var s = '';
    for (var i = 0; i < b.length; i++) s += ('0' + b[i].toString(16)).slice(-2);
    return s;
  }

  async function sha256Hex(bytes) {
    var c = cryptoApi();
    var d = await c.subtle.digest('SHA-256', bytes);
    return toHex(d);
  }

  async function deriveKey(passphrase, salt, iterations, usages) {
    var c = cryptoApi();
    var base = await c.subtle.importKey('raw', toBytes(passphrase), { name: 'PBKDF2' }, false, ['deriveKey']);
    return c.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: iterations, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      usages
    );
  }

  /* Encrypt an archive object with a passphrase → portable encrypted envelope. */
  async function encryptArchive(archiveObj, passphrase) {
    if (!isSupported()) throw new Error('webcrypto_unavailable');
    if (typeof passphrase !== 'string' || passphrase.length < 8) throw new Error('passphrase_too_short');
    var c = cryptoApi();
    var salt = c.getRandomValues(new Uint8Array(SALT_BYTES));
    var iv = c.getRandomValues(new Uint8Array(IV_BYTES));
    var plain = toBytes(JSON.stringify(archiveObj));
    var key = await deriveKey(passphrase, salt, ITERATIONS, ['encrypt']);
    var ctBuf = await c.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, plain);
    var ct = new Uint8Array(ctBuf);
    return {
      format: FORMAT,
      alg: ALG,
      kdf: KDF,
      iterations: ITERATIONS,
      salt_b64: toB64(salt),
      iv_b64: toB64(iv),
      ciphertext_b64: toB64(ct),
      ciphertext_bytes: ct.length,
      ciphertext_sha256: await sha256Hex(ct),
      created_client: 'browser-webcrypto',
      created_at: new Date().toISOString()
    };
  }

  /* Decrypt an envelope. Throws on a wrong passphrase (AES-GCM auth failure). */
  async function decryptArchive(blob, passphrase) {
    if (!isSupported()) throw new Error('webcrypto_unavailable');
    if (!blob || typeof blob !== 'object') throw new Error('encrypted_file_invalid');
    if (blob.format !== FORMAT || blob.alg !== ALG || blob.kdf !== KDF) throw new Error('encrypted_file_unsupported');
    var iterations = parseInt(blob.iterations, 10);
    if (!(iterations >= 100000 && iterations <= 5000000)) throw new Error('encrypted_file_bad_iterations');
    var salt = fromB64(blob.salt_b64);
    var iv = fromB64(blob.iv_b64);
    var ct = fromB64(blob.ciphertext_b64);
    if (salt.length < 16 || iv.length !== 12 || !ct.length) throw new Error('encrypted_file_bad_params');
    if (blob.ciphertext_sha256 && (await sha256Hex(ct)) !== blob.ciphertext_sha256) throw new Error('encrypted_file_checksum_mismatch');
    var c = cryptoApi();
    var key = await deriveKey(passphrase, salt, iterations, ['decrypt']);
    var ptBuf;
    try {
      ptBuf = await c.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, ct);
    } catch (e) {
      throw new Error('wrong_passphrase_or_corrupted');
    }
    return JSON.parse(new TextDecoder().decode(ptBuf));
  }

  /* Whitelisted metadata for admin_ai_archive_record_encrypted — NO key material. */
  function encryptionMeta(blob) {
    return {
      format: blob.format,
      alg: blob.alg,
      kdf: blob.kdf,
      iterations: blob.iterations,
      salt_b64: blob.salt_b64,
      iv_b64: blob.iv_b64,
      ciphertext_bytes: blob.ciphertext_bytes,
      ciphertext_sha256: blob.ciphertext_sha256
    };
  }

  window.C2ArchiveCrypto = {
    VERSION: '1.0.0',
    FORMAT: FORMAT, ALG: ALG, KDF: KDF, ITERATIONS: ITERATIONS,
    isSupported: isSupported,
    encryptArchive: encryptArchive,
    decryptArchive: decryptArchive,
    encryptionMeta: encryptionMeta,
    sha256Hex: sha256Hex
  };
})();
