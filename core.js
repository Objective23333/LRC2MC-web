// LRC2MC 核心逻辑（浏览器 + Node 通用，纯 ES 模块，无第三方依赖）
// 与 Python 版 lrc2mc/generators.py + lrc_parser.py + ogg_info.py + png.py 保持一致

// --------------------------------------------------------------------------
// 常量
// --------------------------------------------------------------------------
export const LYRIC_COLORS = [
  "§l§c", "§l§e", "§l§a", "§l§b", "§l§d", "§l§6",
  "§l§9", "§l§5", "§l§3", "§l§2", "§l§f",
];
export const PROGRESS_WIDTH = 10;
const HASITEM_PLAY = "hasitem={item=lyrics:play,location=slot.weapon.mainhand}";
const HASITEM_STOP = "hasitem={item=lyrics:stop,location=slot.weapon.mainhand}";

const TEXT_ENC = new TextEncoder();

// --------------------------------------------------------------------------
// 小工具
// --------------------------------------------------------------------------
export function fmtTime(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
           : `${m}:${String(s).padStart(2, "0")}`;
}

export function safeAsciiFilename(s) {
  const name = (s || "").replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return name || "music";
}

function actionbarRawtext(lyric, colorCode, elapsedSec, totalSec, filled) {
  const bar = "█".repeat(filled) + "░".repeat(PROGRESS_WIDTH - filled);
  const pct = totalSec ? Math.round(elapsedSec / totalSec * 100) : 0;
  const parts = [{ text: "♪ " }];
  if (lyric) parts.push({ text: colorCode + lyric });
  parts.push({ text: "\n§r§l" });
  parts.push({ text: `▶ ${fmtTime(elapsedSec)}/${fmtTime(totalSec)}   [${bar}] ${pct}%` });
  return JSON.stringify({ rawtext: parts });
}

export function uuid4() {
  if (globalThis.crypto && globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === "x" ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

function jsonFile(name, obj) {
  return { name, data: TEXT_ENC.encode(JSON.stringify(obj, null, 2) + "\n") };
}
function textFile(name, content) {
  return { name, data: TEXT_ENC.encode(content) };
}
function binFile(name, data) {
  return { name, data };
}

// --------------------------------------------------------------------------
// CRC32（标准 CRC-32/ISO-HDLC，多项式 0xEDB88320）
// --------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// --------------------------------------------------------------------------
// 压缩（CompressionStream：'deflate' = zlib，'deflate-raw' = 裸 DEFLATE）
// --------------------------------------------------------------------------
async function compress(bytes, format) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// --------------------------------------------------------------------------
// 字节拼接 / 小端写数
// --------------------------------------------------------------------------
function concatBytes(arrays) {
  let total = 0;
  for (const a of arrays) total += a.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) { out.set(a, off); off += a.length; }
  return out;
}
function u16(v) { const a = new Uint8Array(2); new DataView(a.buffer).setUint16(0, v, true); return a; }
function u32(v) { const a = new Uint8Array(4); new DataView(a.buffer).setUint32(0, v, true); return a; }

// --------------------------------------------------------------------------
// ZIP 打包（生成 .mcpack，文件名均为 ASCII）
// --------------------------------------------------------------------------
export async function zipFiles(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const f of files) {
    const nameBytes = TEXT_ENC.encode(f.name);
    const crc = crc32(f.data);
    let compressed, method;
    try {
      compressed = await compress(f.data, "deflate-raw");
      method = 8;
    } catch (e) {
      compressed = f.data;
      method = 0; // STORE 回退
    }
    const local = concatBytes([
      u32(0x04034b50), u16(20), u16(0), u16(method), u16(0), u16(0),
      u32(crc), u32(compressed.length), u32(f.data.length),
      u16(nameBytes.length), u16(0), nameBytes, compressed,
    ]);
    localParts.push(local);
    const central = concatBytes([
      u32(0x02014b50), u16(20), u16(20), u16(0), u16(method), u16(0), u16(0),
      u32(crc), u32(compressed.length), u32(f.data.length),
      u16(nameBytes.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), nameBytes,
    ]);
    centralParts.push(central);
    offset += local.length;
  }
  const centralDir = concatBytes(centralParts);
  const eocd = concatBytes([
    u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length),
    u32(centralDir.length), u32(offset), u16(0),
  ]);
  return concatBytes([...localParts, centralDir, eocd]);
}

// --------------------------------------------------------------------------
// PNG 生成（纯 JS，用 CompressionStream('deflate') 生成 IDAT）
// --------------------------------------------------------------------------
function pngChunk(type, data) {
  const typeBytes = TEXT_ENC.encode(type);
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(typeBytes, 4);
  out.set(data, 8);
  const crcInput = new Uint8Array(4 + data.length);
  crcInput.set(typeBytes, 0);
  crcInput.set(data, 4);
  dv.setUint32(8 + data.length, crc32(crcInput));
  return out;
}

export async function encodePng(size, pixels) {
  // pixels: Uint8Array RGBA, 长度 = size*size*4
  const stride = size * 4;
  const raw = new Uint8Array(size * (stride + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0; // 每行滤镜类型 0
    raw.set(pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const idat = await compress(raw, "deflate"); // zlib 格式
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, size);
  dv.setUint32(4, size);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type RGBA
  return concatBytes([
    new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", new Uint8Array(0)),
  ]);
}

function blankPixels(size, color) {
  const px = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    px[i * 4] = color[0]; px[i * 4 + 1] = color[1]; px[i * 4 + 2] = color[2]; px[i * 4 + 3] = color[3];
  }
  return px;
}
function gradientPixels(size, top, bottom) {
  const px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const t = size > 1 ? y / (size - 1) : 0;
    const r = Math.round(top[0] + (bottom[0] - top[0]) * t);
    const g = Math.round(top[1] + (bottom[1] - top[1]) * t);
    const b = Math.round(top[2] + (bottom[2] - top[2]) * t);
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255;
    }
  }
  return px;
}
function setPx(px, size, x, y, color) {
  if (x < 0 || x >= size || y < 0 || y >= size) return;
  const i = (y * size + x) * 4;
  px[i] = color[0]; px[i + 1] = color[1]; px[i + 2] = color[2]; px[i + 3] = color[3];
}
function drawNote(px, size, headCy, headCx, headR, stemW, stemH, flag, color) {
  for (let dy = -headR; dy <= headR; dy++) {
    for (let dx = -headR; dx <= headR; dx++) {
      if (dx * dx + dy * dy <= headR * headR) setPx(px, size, headCx + dx, headCy + dy, color);
    }
  }
  const sx = headCx + headR;
  for (let y = headCy - stemH; y <= headCy; y++) for (let w = 0; w < stemW; w++) setPx(px, size, sx + w, y, color);
  const fx = sx + stemW, fy = headCy - stemH;
  for (let i = 0; i < flag; i++) for (let j = 0; j < flag - i; j++) setPx(px, size, fx + j, fy + i, color);
}

async function makeItemIcon() {
  const size = 16;
  const px = blankPixels(size, [0, 0, 0, 0]);
  drawNote(px, size, Math.floor(size * 0.72), Math.floor(size * 0.28),
    Math.max(1, Math.floor(size / 6)), Math.max(1, Math.floor(size / 8)),
    Math.floor(size * 0.5), Math.max(1, Math.floor(size / 5)), [255, 200, 60, 255]);
  return encodePng(size, px);
}
async function makeStopIcon() {
  const size = 16;
  const px = blankPixels(size, [0, 0, 0, 0]);
  const color = [225, 65, 65, 255];
  const m = Math.floor(size / 4);
  for (let y = m; y < size - m; y++) for (let x = m; x < size - m; x++) setPx(px, size, x, y, color);
  return encodePng(size, px);
}
export async function makePackIcon(size = 128) {
  const px = gradientPixels(size, [30, 40, 90], [70, 40, 120]);
  drawNote(px, size, Math.floor(size * 0.74), Math.floor(size * 0.30),
    Math.floor(size * 0.13), Math.floor(size * 0.06), Math.floor(size * 0.46),
    Math.floor(size * 0.18), [255, 255, 255, 255]);
  return encodePng(size, px);
}

// --------------------------------------------------------------------------
// LRC 解析
// --------------------------------------------------------------------------
const META_KEYS = new Set(["ti", "ar", "al", "by", "re", "ve", "au", "length", "offset"]);
const TIMESTAMP_RE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const INLINE_TIME_RE = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;
const META_RE = /^\[([A-Za-z]+)\s*:\s*(.*)\]$/;

function fracToSeconds(frac) {
  if (!frac) return 0;
  if (frac.length <= 2) return parseInt(frac, 10) / Math.pow(10, frac.length);
  return parseInt(frac.slice(0, 3), 10) / 1000;
}

export function parseLrc(text) {
  const meta = {};
  let offsetMs = 0;
  const rawLines = [];
  for (let raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\uFEFF/, "").replace(/\s+$/, "");
    if (!line) continue;
    const m = META_RE.exec(line);
    if (m) {
      const key = m[1].toLowerCase();
      const val = m[2].trim();
      if (key === "offset") {
        const n = parseInt(val, 10);
        if (!isNaN(n)) offsetMs = n;
      } else if (META_KEYS.has(key)) {
        meta[key] = val;
      }
      continue;
    }
    TIMESTAMP_RE.lastIndex = 0;
    const stamps = [];
    let st;
    while ((st = TIMESTAMP_RE.exec(line)) !== null) stamps.push(st);
    if (!stamps.length) continue;
    let lyric = line.slice(stamps[stamps.length - 1].index + stamps[stamps.length - 1][0].length).trim();
    lyric = lyric.replace(INLINE_TIME_RE, "").trim();
    for (const s of stamps) {
      const mm = parseInt(s[1], 10);
      const ss = parseInt(s[2], 10);
      const t = mm * 60 + ss + fracToSeconds(s[3]);
      rawLines.push([t, lyric]);
    }
  }
  if (offsetMs) {
    const off = offsetMs / 1000;
    for (const l of rawLines) l[0] += off;
  }
  const lines = rawLines.filter((l) => l[0] >= 0).sort((a, b) => a[0] - b[0]);
  return { meta, lines };
}

export function decodeLrcText(buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch (e) {
    try {
      return new TextDecoder("gbk").decode(buffer);
    } catch (e2) {
      return new TextDecoder("utf-8").decode(buffer);
    }
  }
}

// --------------------------------------------------------------------------
// OGG 解析
// --------------------------------------------------------------------------
function latin1(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return s;
}
function readI64LE(data, off) {
  let lo = 0n, hi = 0n;
  for (let i = 0; i < 4; i++) lo |= BigInt(data[off + i]) << BigInt(8 * i);
  for (let i = 0; i < 4; i++) hi |= BigInt(data[off + 4 + i]) << BigInt(8 * i);
  const val = (hi << 32n) | lo;
  return val >= (1n << 63n) ? val - (1n << 64n) : val;
}

export function readOggInfo(buffer) {
  const data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (data.length < 4 || !(data[0] === 0x4F && data[1] === 0x67 && data[2] === 0x67 && data[3] === 0x53)) {
    return { ok: false, codec: null, duration: null, sampleRate: 0, reason: "不是有效的 OGG 文件" };
  }
  const head = data.subarray(0, Math.min(8192, data.length));
  const headStr = latin1(head);
  let codec = null, sampleRate = 0;
  const vorbisIdx = headStr.indexOf("\x01vorbis");
  if (vorbisIdx !== -1) {
    codec = "vorbis";
    const off = vorbisIdx + 12;
    if (off + 4 <= data.length) {
      sampleRate = (data[off] | (data[off + 1] << 8) | (data[off + 2] << 16) | (data[off + 3] << 24)) >>> 0;
    }
  } else if (headStr.indexOf("OpusHead") !== -1) {
    codec = "opus";
  }
  let lastGranule = 0n;
  let pos = 0;
  const n = data.length;
  while (pos + 27 <= n && data[pos] === 0x4F && data[pos + 1] === 0x67 && data[pos + 2] === 0x67 && data[pos + 3] === 0x53) {
    const granule = readI64LE(data, pos + 6);
    if (granule >= 0n) lastGranule = granule;
    const numseg = data[pos + 26];
    const segEnd = pos + 27 + numseg;
    if (segEnd > n) break;
    let body = 0;
    for (let i = pos + 27; i < segEnd; i++) body += data[i];
    pos = segEnd + body;
  }
  let duration = null;
  if (codec === "vorbis" && sampleRate > 0) duration = Number(lastGranule) / sampleRate;
  let reason = null;
  if (codec === "vorbis") reason = null;
  else if (codec === "opus") reason = "检测到 OGG Opus 编码，基岩版无法播放，请转换为 OGG Vorbis";
  else reason = "无法识别 OGG 编码（既不是 Vorbis 也不是 Opus）";
  return { ok: codec === "vorbis", codec, duration, sampleRate, reason };
}

// --------------------------------------------------------------------------
// 行为包 / 资源包生成
// --------------------------------------------------------------------------
function buildBehaviorPack(files, title, artist, lines, totalSeconds, packName, author, bpUuid, bpModuleUuid, rpUuid) {
  const bossName = `♪ ${title} — ${artist}`;
  const hp = 4 * totalSeconds;

  files.push(jsonFile("manifest.json", {
    format_version: 2,
    header: {
      name: `${packName} [行为包]`,
      description: `音乐播放器行为包 · ${title} — ${artist}`,
      uuid: bpUuid,
      version: [1, 0, 0],
      min_engine_version: [1, 20, 10],
    },
    modules: [{ type: "data", uuid: bpModuleUuid, version: [1, 0, 0] }],
    dependencies: [{ uuid: rpUuid, version: [1, 0, 0] }],
    metadata: { authors: [author], generated_with: { lrc2mc: ["1.0.0"] } },
  }));

  files.push(jsonFile("items/lyrics_play.json", {
    format_version: "1.20.10",
    "minecraft:item": {
      description: { identifier: "lyrics:play" },
      components: {
        "minecraft:icon": { texture: "lyrics_play" },
        "minecraft:display_name": { value: "♪ 开始播放" },
        "minecraft:max_stack_size": 1,
        "minecraft:hand_equipped": true,
      },
    },
  }));

  files.push(jsonFile("items/lyrics_stop.json", {
    format_version: "1.20.10",
    "minecraft:item": {
      description: { identifier: "lyrics:stop" },
      components: {
        "minecraft:icon": { texture: "lyrics_stop" },
        "minecraft:display_name": { value: "■ 停止播放" },
        "minecraft:max_stack_size": 1,
        "minecraft:hand_equipped": true,
      },
    },
  }));

  files.push(jsonFile("entities/lyrics_hud.json", {
    format_version: "1.16.0",
    "minecraft:entity": {
      description: { identifier: "lyrics:hud", is_spawnable: false, is_summonable: true },
      components: {
        "minecraft:boss": { hud_range: 100000, name: bossName, should_darken_sky: false },
        "minecraft:health": { value: hp, max: hp },
        "minecraft:collision_box": { width: 0.0, height: 0.0 },
        "minecraft:pushable": { is_pushable: false, is_pushable_by_piston: false },
        "minecraft:fire_immune": true,
        "minecraft:is_hidden_when_invisible": true,
        "minecraft:type_family": { family: ["lyrics", "inanimate"] },
      },
      component_groups: {},
      events: {},
    },
  }));

  writeFunctions(files, lines, totalSeconds);
}

function writeFunctions(files, lines, totalSeconds) {
  files.push(jsonFile("functions/tick.json", { values: ["lyrics/tick"] }));

  files.push(textFile("functions/lyrics/tick.mcfunction",
    `execute if entity @a[${HASITEM_PLAY}] unless entity @e[type=lyrics:hud] run function lyrics/play\n` +
    `execute if entity @a[${HASITEM_STOP}] if entity @e[type=lyrics:hud] run function lyrics/stop\n`));

  // 给每句歌词分配随机颜色
  const lineData = [];
  for (const [t, lyric] of lines) {
    const text = lyric.trim();
    if (!text) continue;
    lineData.push([t, text, LYRIC_COLORS[Math.floor(Math.random() * LYRIC_COLORS.length)]]);
  }

  // 每秒：治疗 +4、actionbar 显示歌词+时间+进度
  const secPaths = [];
  let li = 0, cur = null;
  for (let s = 1; s <= totalSeconds; s++) {
    while (li < lineData.length && lineData[li][0] <= s) {
      cur = [lineData[li][1], lineData[li][2]];
      li++;
    }
    const filled = totalSeconds ? Math.round(s / totalSeconds * PROGRESS_WIDTH) : 0;
    const rawtext = actionbarRawtext(cur ? cur[0] : "", cur ? cur[1] : "", s, totalSeconds, filled);
    const path = `lyrics/sec_${s}`;
    files.push(textFile(`functions/${path}.mcfunction`,
      `effect @e[type=lyrics:hud] instant_health 1 0 true\n` +
      `titleraw @a actionbar ${rawtext}\n`));
    secPaths.push([s * 20, path]);
  }

  const scheduleSecs = secPaths.map(([t, p]) => `schedule delay add ${p} ${t}\n`).join("");
  const endTick = totalSeconds * 20 + 10;
  const damageAmount = 4 * totalSeconds - 1;

  files.push(textFile("functions/lyrics/play.mcfunction",
    `function lyrics/clear_schedules\n` +
    `stopsound @a lyrics.song\n` +
    `title @a clear\n` +
    `kill @e[type=lyrics:hud]\n` +
    `execute at @a[${HASITEM_PLAY},c=1] run summon lyrics:hud\n` +
    `effect @e[type=lyrics:hud] invisibility 1000000 0 true\n` +
    `damage @e[type=lyrics:hud] ${damageAmount}\n` +
    `stopsound @a\n` +
    `playsound lyrics.song @a\n` +
    scheduleSecs +
    `schedule delay add lyrics/end ${endTick}\n`));

  files.push(textFile("functions/lyrics/stop.mcfunction",
    `function lyrics/clear_schedules\n` +
    `stopsound @a lyrics.song\n` +
    `title @a clear\n` +
    `kill @e[type=lyrics:hud]\n` +
    `stopsound @a\n`));

  files.push(textFile("functions/lyrics/end.mcfunction",
    `stopsound @a lyrics.song\n` +
    `title @a clear\n` +
    `kill @e[type=lyrics:hud]\n` +
    `stopsound @a\n`));

  const allPaths = secPaths.map(([, p]) => p).concat(["lyrics/end"]);
  files.push(textFile("functions/lyrics/clear_schedules.mcfunction",
    allPaths.map((p) => `schedule delay clear ${p}\n`).join("")));
}

async function buildResourcePack(files, title, artist, oggData, packName, author, rpUuid, rpModuleUuid) {
  files.push(jsonFile("manifest.json", {
    format_version: 2,
    header: {
      name: `${packName} [资源包]`,
      description: `音乐播放器资源包 · ${title} — ${artist}`,
      uuid: rpUuid,
      version: [1, 0, 0],
      min_engine_version: [1, 20, 10],
    },
    modules: [{ type: "resources", uuid: rpModuleUuid, version: [1, 0, 0] }],
    metadata: { authors: [author] },
  }));

  files.push(jsonFile("sounds/sound_definitions.json", {
    format_version: "1.14.0",
    sound_definitions: {
      "lyrics.song": {
        category: "music",
        sounds: [{ name: "sounds/music/song", stream: true }],
      },
    },
  }));

  files.push(jsonFile("sounds/sounds.json", {
    entity_sounds: {
      entities: {
        "lyrics:hud": {
          events: {
            hurt: { sound: "lyrics.song", volume: 0.0 },
            death: { sound: "lyrics.song", volume: 0.0 },
          },
        },
      },
    },
  }));

  files.push(binFile("sounds/music/song.ogg", oggData));

  files.push(jsonFile("textures/item_texture.json", {
    resource_pack_name: "lyrics",
    texture_name: "atlas.items",
    texture_data: {
      lyrics_play: { textures: "textures/items/lyrics_play" },
      lyrics_stop: { textures: "textures/items/lyrics_stop" },
    },
  }));

  files.push(binFile("textures/items/lyrics_play.png", await makeItemIcon()));
  files.push(binFile("textures/items/lyrics_stop.png", await makeStopIcon()));
  files.push(binFile("pack_icon.png", await makePackIcon()));
}

// --------------------------------------------------------------------------
// 入口
// --------------------------------------------------------------------------
export async function generate({ title, artist, lines, durationSeconds, oggData, packName, author }) {
  let totalSeconds;
  if (durationSeconds && durationSeconds > 0) {
    totalSeconds = Math.max(1, Math.round(durationSeconds));
  } else {
    const lastT = lines.length ? lines[lines.length - 1][0] : 0;
    totalSeconds = Math.max(1, Math.round(lastT) + 5);
  }

  const usable = lines.filter(([t]) => t <= totalSeconds + 1.0);

  const bpUuid = uuid4();
  const bpModuleUuid = uuid4();
  const rpUuid = uuid4();
  const rpModuleUuid = uuid4();

  const bpFiles = [];
  const rpFiles = [];
  buildBehaviorPack(bpFiles, title, artist, usable, totalSeconds, packName, author, bpUuid, bpModuleUuid, rpUuid);
  await buildResourcePack(rpFiles, title, artist, oggData, packName, author, rpUuid, rpModuleUuid);

  const bpZip = await zipFiles(bpFiles);
  const rpZip = await zipFiles(rpFiles);
  const safe = safeAsciiFilename(packName);
  return {
    totalSeconds,
    bp: { filename: `${safe}_BP.mcpack`, data: bpZip },
    rp: { filename: `${safe}_RP.mcpack`, data: rpZip },
  };
}
