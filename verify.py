# -*- coding: utf-8 -*-
"""用 Python 交叉验证 Node 生成的 .mcpack 与 PNG 是否合法。"""
import json
import os
import zipfile

from PIL import Image

BASE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "_test_out")
BP = os.path.join(BASE, "TestPack_BP.mcpack")
RP = os.path.join(BASE, "TestPack_RP.mcpack")


def check_zip(path, expect_entries):
    assert os.path.isfile(path), "缺少文件 " + path
    with zipfile.ZipFile(path) as z:
        bad = z.testzip()  # 校验 CRC
        assert bad is None, "zip CRC 错误: %s" % bad
        names = set(z.namelist())
        for e in expect_entries:
            assert e in names, "zip 缺少条目: %s" % e
        # 所有 .json / .mcfunction 可解析
        for n in z.namelist():
            if n.endswith(".json"):
                json.loads(z.read(n).decode("utf-8"))
        print("[%s] 条目数=%d，CRC 与 JSON 全部合法" % (os.path.basename(path), len(names)))
    return names


print("=== 行为包 ===")
check_zip(BP, ["manifest.json", "items/lyrics_play.json", "items/lyrics_stop.json",
               "entities/lyrics_hud.json", "functions/tick.json",
               "functions/lyrics/tick.mcfunction", "functions/lyrics/play.mcfunction",
               "functions/lyrics/sec_1.mcfunction", "functions/lyrics/sec_60.mcfunction"])

print("\n=== 资源包 ===")
check_zip(RP, ["manifest.json", "sounds/sound_definitions.json", "sounds/sounds.json",
               "sounds/music/song.ogg", "textures/item_texture.json",
               "textures/items/lyrics_play.png", "textures/items/lyrics_stop.png", "pack_icon.png"])

# 校验 PNG 能被 Pillow 打开且尺寸正确
print("\n=== PNG 校验 ===")
with zipfile.ZipFile(RP) as z:
    checks = [
        ("textures/items/lyrics_play.png", (16, 16)),
        ("textures/items/lyrics_stop.png", (16, 16)),
        ("pack_icon.png", (128, 128)),
    ]
    for name, expect in checks:
        data = z.read(name)
        img = Image.open(__import__("io").BytesIO(data))
        img.load()
        assert img.size == expect, "%s 尺寸错误: %s" % (name, img.size)
        assert img.mode == "RGBA", "%s 模式错误: %s" % (name, img.mode)
        print("%s 尺寸=%s 模式=%s ✓" % (name, img.size, img.mode))

# 交叉校验：依赖 UUID 匹配
print("\n=== UUID 交叉校验 ===")
with zipfile.ZipFile(BP) as z:
    bp_manifest = json.loads(z.read("manifest.json").decode("utf-8"))
    play = z.read("functions/lyrics/play.mcfunction").decode("utf-8")
    sec1 = z.read("functions/lyrics/sec_1.mcfunction").decode("utf-8")
with zipfile.ZipFile(RP) as z:
    rp_manifest = json.loads(z.read("manifest.json").decode("utf-8"))
assert bp_manifest["dependencies"][0]["uuid"] == rp_manifest["header"]["uuid"], "依赖 UUID 不匹配"
print("依赖 UUID 匹配 ✓")

# 抽查关键函数内容
print("\n=== play.mcfunction 前 9 行 ===")
print("\n".join(play.splitlines()[:9]))
print("\n=== sec_1.mcfunction ===")
print(sec1)

print("\n全部交叉校验通过 ✓")
