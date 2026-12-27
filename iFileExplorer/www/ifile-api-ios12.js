/*!
 * iFile Explorer Browser API (iFileAPI v1.0)
 * Pure ES5 JavaScript — Verified for iPhone 6 / Safari iOS 12.5.8
 * Zero dependencies · IndexedDB ArrayBuffer storage · localStorage settings · CRC32 ZIP · Wi-Fi XHR Client
 */
(function (global) {
  "use strict";

  var DB_NAME = "iFileExplorerDB";
  var DB_VERSION = 1;
  var STORE_ITEMS = "items";
  var STORE_BLOBS = "blobs";
  var SETTINGS_KEY = "ifile_settings_v1";
  var dbCache = null;

  function generateId() {
    var hex = "0123456789abcdef";
    var out = "";
    var i;
    if (global.crypto && typeof global.crypto.getRandomValues === "function") {
      var buf = new Uint8Array(16);
      global.crypto.getRandomValues(buf);
      buf[6] = (buf[6] & 15) | 64;
      buf[8] = (buf[8] & 63) | 128;
      for (i = 0; i < 16; i++) {
        out += hex.charAt((buf[i] >> 4) & 15) + hex.charAt(buf[i] & 15);
        if (i === 3 || i === 5 || i === 7 || i === 9) out += "-";
      }
      return out;
    }
    return "id-" + Date.now().toString(16) + "-" + Math.floor(Math.random() * 4294967295).toString(16);
  }

  function getExtension(name) {
    var s = String(name || "").trim();
    var idx = s.lastIndexOf(".");
    if (idx <= 0 || idx === s.length - 1) return "";
    return s.slice(idx + 1).toLowerCase();
  }

  function inferMime(name, provided) {
    if (provided && provided !== "application/octet-stream") return provided;
    var ext = getExtension(name);
    var map = {
      png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
      svg: "image/svg+xml", bmp: "image/bmp", webp: "image/webp",
      mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", aac: "audio/aac",
      mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime",
      pdf: "application/pdf", zip: "application/zip",
      txt: "text/plain", md: "text/markdown", json: "application/json",
      csv: "text/csv", html: "text/html", css: "text/css", js: "application/javascript"
    };
    return map[ext] || "application/octet-stream";
  }

  function classify(name, mime) {
    var ext = getExtension(name);
    var m = String(mime || "").toLowerCase();
    if (m.indexOf("image/") === 0 || ext === "png" || ext === "jpg" || ext === "jpeg" || ext === "gif") return "image";
    if (m.indexOf("audio/") === 0 || ext === "mp3" || ext === "m4a" || ext === "wav" || ext === "aac") return "audio";
    if (m.indexOf("video/") === 0 || ext === "mp4" || ext === "m4v" || ext === "mov") return "video";
    if (m === "application/pdf" || ext === "pdf") return "pdf";
    if (m === "application/zip" || ext === "zip") return "archive";
    if (m.indexOf("text/") === 0 || ext === "json" || ext === "js" || ext === "md" || ext === "csv") return "text";
    return "other";
  }

  function sanitizeName(name) {
    var c = String(name || "").replace(/[\\/:*?"<>|]/g, "_").trim();
    if (!c || c === "." || c === "..") return "untitled";
    return c;
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return "0 B";
    var units = ["B", "KB", "MB", "GB"];
    var idx = 0;
    var val = bytes;
    while (val >= 1024 && idx < units.length - 1) { val = val / 1024; idx++; }
    return (idx === 0 ? String(Math.round(val)) : val.toFixed(1)) + " " + units[idx];
  }

  /* Opens IndexedDB (stores ArrayBuffer payloads to avoid iOS 12 Blob bug) */
  function openDB() {
    if (dbCache) return Promise.resolve(dbCache);
    return new Promise(function (resolve, reject) {
      if (!global.indexedDB) {
        reject(new Error("IndexedDB not supported in this browser."));
        return;
      }
      var req = global.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE_ITEMS)) {
          var s = db.createObjectStore(STORE_ITEMS, { keyPath: "id" });
          s.createIndex("parentId", "parentId", { unique: false });
          s.createIndex("category", "category", { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_BLOBS)) {
          db.createObjectStore(STORE_BLOBS);
        }
      };
      req.onsuccess = function () { dbCache = req.result; resolve(dbCache); };
      req.onerror = function () { reject(req.error || new Error("IndexedDB open error")); };
    });
  }

  function listAll() {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_ITEMS, "readonly");
        var items = [];
        var req = tx.objectStore(STORE_ITEMS).openCursor();
        req.onsuccess = function () {
          var c = req.result;
          if (c) { items.push(c.value); c.continue(); } else { resolve(items); }
        };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function getBuffer(id) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_BLOBS, "readonly");
        var req = tx.objectStore(STORE_BLOBS).get(id);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function createFolder(name, parentId) {
    var now = Date.now();
    var entry = {
      id: generateId(),
      name: sanitizeName(name),
      kind: "folder",
      parentId: parentId || null,
      mimeType: "inode/directory",
      size: 0,
      category: "folder",
      extension: "",
      createdAt: now,
      updatedAt: now
    };
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_ITEMS, "readwrite");
        tx.objectStore(STORE_ITEMS).put(entry);
        tx.oncomplete = function () { resolve(entry); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  function saveFile(name, arrayBuffer, parentId, mimeType) {
    var clean = sanitizeName(name);
    var mime = inferMime(clean, mimeType);
    var now = Date.now();
    var entry = {
      id: generateId(),
      name: clean,
      kind: "file",
      parentId: parentId || null,
      mimeType: mime,
      size: arrayBuffer.byteLength,
      category: classify(clean, mime),
      extension: getExtension(clean),
      createdAt: now,
      updatedAt: now
    };
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction([STORE_ITEMS, STORE_BLOBS], "readwrite");
        tx.objectStore(STORE_ITEMS).put(entry);
        tx.objectStore(STORE_BLOBS).put(arrayBuffer.slice(0), entry.id);
        tx.oncomplete = function () { resolve(entry); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  function rename(id, newName) {
    return listAll().then(function (all) {
      var item = null;
      for (var i = 0; i < all.length; i++) { if (all[i].id === id) item = all[i]; }
      if (!item) throw new Error("Item not found");
      item.name = sanitizeName(newName);
      if (item.kind === "file") {
        item.mimeType = inferMime(item.name);
        item.extension = getExtension(item.name);
        item.category = classify(item.name, item.mimeType);
      }
      item.updatedAt = Date.now();
      return openDB().then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx = db.transaction(STORE_ITEMS, "readwrite");
          tx.objectStore(STORE_ITEMS).put(item);
          tx.oncomplete = function () { resolve(item); };
          tx.onerror = function () { reject(tx.error); };
        });
      });
    });
  }

  function remove(id) {
    return listAll().then(function (all) {
      var ids = [id];
      var q = [id];
      while (q.length > 0) {
        var cur = q.shift();
        for (var i = 0; i < all.length; i++) {
          if (all[i].parentId === cur) {
            ids.push(all[i].id);
            if (all[i].kind === "folder") q.push(all[i].id);
          }
        }
      }
      return openDB().then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx = db.transaction([STORE_ITEMS, STORE_BLOBS], "readwrite");
          var si = tx.objectStore(STORE_ITEMS);
          var sb = tx.objectStore(STORE_BLOBS);
          for (var j = 0; j < ids.length; j++) { si.delete(ids[j]); sb.delete(ids[j]); }
          tx.oncomplete = function () { resolve(ids.length); };
          tx.onerror = function () { reject(tx.error); };
        });
      });
    });
  }

  /* Pure-ES5 CRC32 & STORE ZIP builder (works on iOS 12.5.8 without CompressionStream) */
  var crcTable = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    var c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) c = (c >>> 8) ^ crcTable[(c ^ bytes[i]) & 0xff];
    return (c ^ 0xffffffff) >>> 0;
  }

  function utf8Bytes(str) {
    var s = unescape(encodeURIComponent(str));
    var arr = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) arr[i] = s.charCodeAt(i);
    return arr;
  }

  function createStoreZip(entries) {
    /* entries: [{ name: "file.txt", data: Uint8Array }] */
    var localParts = [];
    var centralParts = [];
    var offset = 0;
    for (var i = 0; i < entries.length; i++) {
      var nameBytes = utf8Bytes(entries[i].name);
      var data = entries[i].data;
      var crc = crc32(data);
      var lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true);
      lh.setUint16(4, 20, true);
      lh.setUint16(6, 0x0800, true);
      lh.setUint16(8, 0, true);
      lh.setUint32(14, crc, true);
      lh.setUint32(18, data.length, true);
      lh.setUint32(22, data.length, true);
      lh.setUint16(26, nameBytes.length, true);
      localParts.push(new Uint8Array(lh.buffer), nameBytes, data);

      var ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true);
      ch.setUint16(4, 20, true);
      ch.setUint16(6, 20, true);
      ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true);
      ch.setUint32(16, crc, true);
      ch.setUint32(20, data.length, true);
      ch.setUint32(24, data.length, true);
      ch.setUint16(28, nameBytes.length, true);
      ch.setUint32(42, offset, true);
      centralParts.push(new Uint8Array(ch.buffer), nameBytes);
      offset += 30 + nameBytes.length + data.length;
    }
    var cdSize = 0;
    for (var c = 0; c < centralParts.length; c++) cdSize += centralParts[c].length;
    var eocd = new DataView(new ArrayBuffer(22));
    eocd.setUint32(0, 0x06054b50, true);
    eocd.setUint16(8, entries.length, true);
    eocd.setUint16(10, entries.length, true);
    eocd.setUint32(12, cdSize, true);
    eocd.setUint32(16, offset, true);
    var all = localParts.concat(centralParts, [new Uint8Array(eocd.buffer)]);
    return new Blob(all, { type: "application/zip" });
  }

  /* Local Wi-Fi Transfer Server XHR client (iOS 12.5.8 compatible) */
  function xhr(method, url, token, body, contentType, responseType, onProgress) {
    return new Promise(function (resolve, reject) {
      var r = new XMLHttpRequest();
      r.open(method, url, true);
      if (token) r.setRequestHeader("X-iFile-Token", token);
      if (contentType) r.setRequestHeader("Content-Type", contentType);
      if (responseType) r.responseType = responseType;
      if (onProgress) {
        var target = (method === "POST" || method === "PUT") ? r.upload : r;
        if (target) target.onprogress = function (e) {
          if (e.lengthComputable && e.total > 0) onProgress(Math.round((e.loaded / e.total) * 100));
        };
      }
      r.onload = function () {
        if (r.status >= 200 && r.status < 300) resolve(r);
        else reject(new Error("HTTP " + r.status));
      };
      r.onerror = function () { reject(new Error("Network error reaching Wi-Fi server")); };
      r.send(body || null);
    });
  }

  global.iFileAPI = {
    version: "1.0.0-ios12",
    generateId: generateId,
    getExtension: getExtension,
    inferMime: inferMime,
    classify: classify,
    formatBytes: formatBytes,
    openDB: openDB,
    listAll: listAll,
    getBuffer: getBuffer,
    createFolder: createFolder,
    saveFile: saveFile,
    rename: rename,
    remove: remove,
    createStoreZip: createStoreZip,
    getSettings: function () {
      try { return JSON.parse(global.localStorage.getItem(SETTINGS_KEY) || "{}"); } catch (e) { return {}; }
    },
    saveSettings: function (obj) {
      try { global.localStorage.setItem(SETTINGS_KEY, JSON.stringify(obj)); } catch (e) {}
    },
    wifi: {
      ping: function (baseUrl, token) {
        return xhr("GET", baseUrl.replace(/\/+$/, "") + "/api/ping", token).then(function (r) { return JSON.parse(r.responseText); });
      },
      list: function (baseUrl, token, path) {
        return xhr("GET", baseUrl.replace(/\/+$/, "") + "/api/files?path=" + encodeURIComponent(path || ""), token).then(function (r) { return JSON.parse(r.responseText); });
      },
      download: function (baseUrl, token, path, onProgress) {
        return xhr("GET", baseUrl.replace(/\/+$/, "") + "/api/download?path=" + encodeURIComponent(path), token, null, null, "arraybuffer", onProgress).then(function (r) { return r.response; });
      },
      upload: function (baseUrl, token, dir, name, buffer, mime, onProgress) {
        var u = baseUrl.replace(/\/+$/, "") + "/api/upload?path=" + encodeURIComponent(dir || "") + "&name=" + encodeURIComponent(name);
        return xhr("POST", u, token, buffer, mime || "application/octet-stream", null, onProgress);
      }
    }
  };
})(window);