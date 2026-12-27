import { parseLrc, decodeLrcText, readOggInfo, generate } from "./core.js";

// 状态
let lrcLines = null;
let lrcMeta = {};
let oggBuffer = null;
let oggInfo = null;
let lastResult = null;

// DOM
const $ = (id) => document.getElementById(id);
const lrcInput = $("lrc-input");
const oggInput = $("ogg-input");
const lrcCard = $("lrc-card");
const oggCard = $("ogg-card");
const lrcName = $("lrc-name");
const oggName = $("ogg-name");
const titleEl = $("title");
const artistEl = $("artist");
const durationEl = $("duration");
const packnameEl = $("packname");
const authorEl = $("author");
const generateBtn = $("generate-btn");
const generateText = $("generate-text");
const statusEl = $("status");
const resultEl = $("result");

function showStatus(msg, kind = "info") {
  statusEl.hidden = false;
  statusEl.className = "status " + kind;
  statusEl.textContent = msg;
}

function setBusy(busy) {
  generateBtn.disabled = busy;
  generateText.textContent = busy ? "生成中…" : "生成两个 .mcpack";
}

// 文件选择
lrcCard.addEventListener("click", () => lrcInput.click());
oggCard.addEventListener("click", () => oggInput.click());

lrcInput.addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const buf = new Uint8Array(await file.arrayBuffer());
    const text = decodeLrcText(buf);
    const { meta, lines } = parseLrc(text);
    lrcMeta = meta;
    lrcLines = lines;
    if (meta.ti) titleEl.value = meta.ti;
    if (meta.ar) artistEl.value = meta.ar;
    if (!packnameEl.value) packnameEl.value = meta.ti || "MusicPlayer";
    lrcName.textContent = file.name;
    lrcCard.classList.add("done");
    showStatus(`已解析 LRC：${lines.length} 行歌词` + (Object.keys(meta).length ? `，标签：${Object.keys(meta).join("/")}` : ""), "ok");
  } catch (err) {
    lrcLines = null;
    lrcCard.classList.remove("done");
    lrcName.textContent = "解析失败";
    showStatus("LRC 解析失败：" + err.message, "err");
  }
});

oggInput.addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    oggBuffer = new Uint8Array(await file.arrayBuffer());
    oggInfo = readOggInfo(oggBuffer);
    if (oggInfo.duration) durationEl.value = oggInfo.duration.toFixed(2);
    oggName.textContent = file.name;
    oggCard.classList.add("done");
    if (oggInfo.ok) {
      showStatus(`已读取 OGG 时长：${oggInfo.duration.toFixed(2)} 秒`, "ok");
    } else {
      showStatus("警告：" + (oggInfo.reason || "OGG 无法识别"), "warn");
    }
  } catch (err) {
    oggBuffer = null;
    oggCard.classList.remove("done");
    oggName.textContent = "读取失败";
    showStatus("OGG 读取失败：" + err.message, "err");
  }
});

// 下载
function download(filename, data) {
  const blob = new Blob([data], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// 生成
generateBtn.addEventListener("click", async () => {
  if (!lrcLines || !lrcLines.length) {
    showStatus("请先选择 LRC 歌词文件", "err");
    return;
  }
  if (!oggBuffer) {
    showStatus("请先选择 OGG 歌曲文件", "err");
    return;
  }
  if (oggInfo && !oggInfo.ok) {
    if (!confirm((oggInfo.reason || "OGG 无法识别") + "\n是否仍继续生成？")) return;
  }

  const title = titleEl.value.trim() || "未知歌曲";
  const artist = artistEl.value.trim() || "未知作者";
  const packName = packnameEl.value.trim() || "MusicPlayer";
  const author = authorEl.value.trim() || "lrc2mc";
  const parsedDuration = parseFloat(durationEl.value);
  const durationSeconds = !isNaN(parsedDuration) && parsedDuration > 0
    ? parsedDuration
    : (oggInfo && oggInfo.duration) || 0;

  setBusy(true);
  showStatus(`开始生成…（歌词 ${lrcLines.length} 行）`, "info");
  try {
    const result = await generate({
      title, artist, lines: lrcLines, durationSeconds,
      oggData: oggBuffer, packName, author,
    });
    lastResult = result;
    $("bp-filename").textContent = result.bp.filename;
    $("rp-filename").textContent = result.rp.filename;
    resultEl.hidden = false;
    showStatus(`生成成功！共 ${result.totalSeconds} 秒，点击下方卡片下载。`, "ok");
    resultEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (err) {
    showStatus("生成失败：" + err.message, "err");
  } finally {
    setBusy(false);
  }
});

$("dl-bp").addEventListener("click", () => {
  if (lastResult) download(lastResult.bp.filename, lastResult.bp.data);
});
$("dl-rp").addEventListener("click", () => {
  if (lastResult) download(lastResult.rp.filename, lastResult.rp.data);
});

// 点击复制 give 指令
document.querySelectorAll(".cmd").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const cmd = btn.dataset.cmd;
    try {
      await navigator.clipboard.writeText(cmd);
      const old = btn.textContent;
      btn.textContent = "已复制 ✓";
      btn.classList.add("copied");
      setTimeout(() => { btn.textContent = old; btn.classList.remove("copied"); }, 1200);
    } catch (e) {
      // 回退：选中文本，方便手动复制
      const range = document.createRange();
      range.selectNodeContents(btn);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
  });
});

// 注册 Service Worker（PWA 离线）
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}
