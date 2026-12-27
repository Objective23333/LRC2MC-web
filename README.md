# LRC2MC · Web 版（PWA）

<div align="center">

**在浏览器本地把 LRC 歌词 + OGG 歌曲，一键生成 Minecraft 基岩版音乐包（.mcpack）**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![PWA](https://img.shields.io/badge/PWA-可安装-blue)
![Offline](https://img.shields.io/badge/离线-支持-green)
![No Dependencies](https://img.shields.io/badge/第三方依赖-零-orange)

手机上打开即可用，可「添加到主屏幕」当 App 使用，支持离线。

**文件全程在本地浏览器处理，不会上传到任何服务器。**

</div>

---

## ✨ 功能

- 📄 解析 LRC 歌词（元数据、时间戳、offset、多时间戳、增强型 LRC，兼容 UTF-8/GBK）
- 🎵 解析 OGG 时长、校验 Vorbis 编码（Opus 会警告）
- 🎨 生成两个 `.mcpack`（行为包 + 资源包），内容与桌面版一致
- 🎮 双物品触发、填充式 Boss 进度条、随机彩色加粗歌词 + 时间 + 进度条
- 📱 移动端优先界面，PWA 可离线、可安装到主屏幕

## 🚀 部署 / 使用

### 方式一：部署到 GitHub Pages（推荐，手机上直接用）

1. 把这个目录里的所有文件上传到一个 GitHub 仓库。
2. 仓库 → **Settings** → **Pages** → Source 选 **Deploy from a branch** → 分支选 `main`、目录选 `/ (root)` → Save。
3. 约 1 分钟后，访问 `https://你的用户名.github.io/仓库名/`。
4. 手机上用 Chrome 打开 → 右上角菜单 → **添加到主屏幕**。

### 方式二：本地测试

> ⚠️ 不要直接双击 `index.html`（`file://` 协议下 ES 模块会被浏览器拦截），请用本地服务器：

```bash
# 进入本目录后任选其一：
python -m http.server 8000
# 或 Node：
npx http-server
```

然后浏览器打开 `http://localhost:8000`。

## 🎮 游戏内使用（重要）

1. 网页上选好 LRC + OGG → 生成 → 下载两个 `.mcpack`。
2. 把两个 `.mcpack` 导入 Minecraft 基岩版。
3. 进入世界，在「**行为包**」和「**资源包**」里都启用。
4. 进入世界后，在聊天框输入以下两条指令获取播放物品：

```
/give @s lyrics:play
/give @s lyrics:stop
```

| 物品 | 用法 |
| --- | --- |
| ♪ 开始播放 | 切到主手一下 → 自动播放（Boss 进度条 + 彩色歌词 + 时间进度条），之后可收起 |
| ■ 停止播放 | 切到主手一下 → 停止播放 |

## 📁 目录结构

```
lrc2mc-web/
├── index.html            # 页面结构
├── style.css             # 样式
├── app.js                # 界面逻辑（选文件、生成、下载）
├── core.js               # 核心逻辑（LRC/OGG 解析、PNG、ZIP、包生成）
├── manifest.webmanifest  # PWA 清单
├── sw.js                 # Service Worker（离线缓存）
├── icon-192.png / icon-512.png  # 应用图标
├── make-icons.js         # 重新生成图标（Node）
├── test.js               # Node 自检脚本
└── verify.py             # Python 交叉校验脚本
```

## 🔧 技术说明

- **零后端**：所有逻辑（LRC 解析、OGG 解析、PNG 生成、ZIP 打包）都在浏览器本地用 JavaScript 完成。
- **ZIP 打包**：自实现的 ZIP 编码器（DEFLATE 用浏览器原生 `CompressionStream`），无第三方依赖。
- **PNG 生成**：纯 JS 编码 + `CompressionStream('deflate')` 生成 IDAT，无 Canvas 依赖。
- **编码兼容**：LRC 用 `TextDecoder` 先试 UTF-8，失败再试 GBK。
- **一致性**：核心逻辑与桌面版 `generators.py` 逐一对齐，`test.js` + `verify.py` 可交叉验证输出完全一致。

## 🧪 自检

```bash
node test.js        # 生成测试包到 _test_out/
python verify.py    # 用 zipfile + Pillow 校验产物合法
node make-icons.js  # 重新生成应用图标
```

## 桌面版

- **本项目的桌面 EXE 版**（Python + PyInstaller）见 [LRC2MC 桌面版仓库](https://github.com/Objective23333/LRC2MC)，两者生成的 `.mcpack` 内容完全一致。

---
## LRC文件获取推荐
- **LRC歌词文件获取**可去开源仓库下载电脑版EXE程序--->(https://github.com/jitwxs/163MusicLyrics/)

