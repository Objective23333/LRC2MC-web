// Node 自检：验证核心逻辑，输出 .mcpack 与 PNG 供 Python 交叉校验
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseLrc, readOggInfo, generate } from "./core.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, "_test_out");

const SAMPLE_LRC = `[ti:晴天]
[ar:周杰伦]
[al:叶惠美]
[offset:0]
[00:00.00]故事的小黄花
[00:05.50]从出生那年就飘着
[00:11.20]童年的荡秋千
[00:16.80]随记忆一直晃到现在
[00:22.40]rui sou sou xi dou xi la
[00:28.00]sou la xi xi xi xi la xi la sou
`;

function buildFakeOgg(sampleRate = 44100, durationSec = 60) {
  // 构造一个结构可被 readOggInfo 识别的假 OGG（Vorbis 标识头 + 最后一页 granule）
  const enc = new TextEncoder();
  const ident = new Uint8Array(30);
  ident.set([0x01], 0);
  ident.set(enc.encode("vorbis"), 1);           // "0x01vorbis"
  new DataView(ident.buffer).setUint32(12, sampleRate, true); // 采样率
  ident[11] = 2;                                 // 声道数

  function page(headerType, granule, packet) {
    const body = packet;
    const lacing = new Uint8Array([body.length]);
    const buf = new Uint8Array(27 + 1 + body.length);
    buf.set(enc.encode("OggS"), 0);
    buf[4] = 0;             // version
    buf[5] = headerType;    // header_type
    // granule (8 bytes LE)
    const dv = new DataView(buf.buffer);
    dv.setBigInt64(6, BigInt(granule), true);
    buf[26] = 1;            // numseg
    buf.set(lacing, 27);
    buf.set(body, 28);
    return buf;
  }

  const page1 = page(2, 0, ident);                       // 首页
  const page2 = page(0, sampleRate * durationSec, new Uint8Array([1, 2, 3])); // 末页
  const total = new Uint8Array(page1.length + page2.length);
  total.set(page1, 0);
  total.set(page2, page1.length);
  return total;
}

async function main() {
  mkdirSync(OUT, { recursive: true });

  // 1. LRC 解析
  const { meta, lines } = parseLrc(SAMPLE_LRC);
  console.log("LRC meta:", JSON.stringify(meta));
  console.log("LRC lines:", lines.length);

  // 2. OGG 解析
  const ogg = buildFakeOgg(44100, 60);
  const info = readOggInfo(ogg);
  console.log("OGG info:", JSON.stringify(info));
  if (!info.ok || Math.abs(info.duration - 60) > 0.01) {
    throw new Error("OGG 解析结果不符合预期: " + JSON.stringify(info));
  }

  // 3. 生成包
  const result = await generate({
    title: meta.ti || "未知歌曲",
    artist: meta.ar || "未知作者",
    lines,
    durationSeconds: info.duration,
    oggData: ogg,
    packName: "TestPack",
    author: "tester",
  });
  console.log("totalSeconds:", result.totalSeconds);
  console.log("BP entries bytes:", result.bp.data.length, "->", result.bp.filename);
  console.log("RP entries bytes:", result.rp.data.length, "->", result.rp.filename);

  writeFileSync(join(OUT, result.bp.filename), result.bp.data);
  writeFileSync(join(OUT, result.rp.filename), result.rp.data);
  console.log("已写出到", OUT);
  console.log("Node 自检通过 ✓");
}

main().catch((e) => { console.error(e); process.exit(1); });
