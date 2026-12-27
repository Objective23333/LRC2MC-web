// 生成 PWA 应用图标（192 / 512）
import { writeFileSync } from "node:fs";
import { makePackIcon } from "./core.js";

const icons = { "icon-192.png": 192, "icon-512.png": 512 };
for (const [name, size] of Object.entries(icons)) {
  const png = await makePackIcon(size);
  writeFileSync(name, png);
  console.log(name, png.length, "bytes");
}
console.log("图标生成完成 ✓");
