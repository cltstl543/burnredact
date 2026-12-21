<div align="center">

# 🔥 BurnRedact（真·物理销毁隐私脱敏 & 隐藏元数据 X 光机）

**你在 PDF 上画的黑框压根没删字。BurnRedact 帮你从底层物理彻底烧毁。**

透视照片精确 GPS 定位 · 揪出 PNG 隐藏 AI 提示词 · 揭穿 PDF 假打码与真实作者 · 100% 本地离线销毁  
**打开网页就能用 · 0 字节上传服务器 · 断网可用 · 零依赖命令行**

[![打开离线隐私工作台](https://img.shields.io/badge/打开在线工作台-断网也能用_0上传-F97316?style=for-the-badge)](https://cltstl543.github.io/burnredact/)
[![CI](https://github.com/cltstl543/burnredact/actions/workflows/ci.yml/badge.svg)](https://github.com/cltstl543/burnredact/actions/workflows/ci.yml)
[![零依赖](https://img.shields.io/badge/运行时依赖-0-10B981.svg)](#)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md) | 简体中文

</div>

---

## 为什么发简历、发合同、发照片前一定要先测一下？

1. **PDF 假打码陷阱**：很多人用系统预览、Word 或手机标注画个黑框盖住手机号、身份证、薪资——**其实底下的文字层一个字都没删**，别人拖鼠标一复制全出来！
2. **照片偷偷带走你家定位**：手机原图里的 EXIF 藏着精确到门牌号的 GPS 经纬度、拍摄时间、手机型号甚至机主信息。
3. **AI 生图 PNG 暗藏提示词**：Stable Diffusion / ComfyUI 导出的 PNG 会把完整提示词和参数写进 `tEXt` 隐藏块里。
4. **PDF 隐藏作者与电脑名**：Word / WPS / macOS 导出的 PDF 常常偷偷塞进了你的系统用户名、软件版本和修改时间。

**BurnRedact 先给你照一遍「隐私 X 光」，再把你框选的敏感区域和所有隐藏元数据物理级烧毁——全部在你本机完成，0 字节上传云端。**

👉 **[直接打开中文离线工作台（内置「带雷简历 PDF」和「带 GPS 照片」一键试玩）→](https://cltstl543.github.io/burnredact/)**

---

## 核心真功夫（不是糊一层假黑框）

- **纯二进制 JPEG EXIF/GPS 解析 & 无损剥离**：底层解析大小端 TIFF IFD，精确提取经纬度与设备信息；命令行版支持**不重新压缩画质**的字节级无损清理。
- **PNG 隐藏块扫描**：自动揪出 ComfyUI / SD 偷偷塞进 `tEXt`/`iTXt` 里的 AI 提示词和 `eXIf` 块。
- **高精度双语敏感词扫描**：内置**中国 18 位身份证国标 mod-11 校验**与 **银行卡 Luhn 校验**，同时检出手机号、邮箱、API Key（`sk-` / `ghp_` / `AKIA`）与自定义关键词。
- **真·物理光栅化 PDF 1.4 重建**：导出 PDF 时将打码区烧进高清像素并重建纯图像 PDF（**零字体对象、零可复制文字层、零 `/Info` 作者元数据**）。
- **导出后当场二次取证复验**：每导出一份文件，立刻对导出字节重新扫描，给出 **「0 元数据 · 0 定位 · 0 可恢复文字层」** 的实测绿灯证明。

---

## 命令行版（可选，支持 CI / Git 钩子防泄密门禁）

```bash
# Windows PowerShell
irm https://raw.githubusercontent.com/cltstl543/burnredact/main/install.ps1 | iex

# macOS / Linux
curl -fsSL https://raw.githubusercontent.com/cltstl543/burnredact/main/install.sh | sh

# 扫描任意 PDF/照片（加上 --fail-on-leak 可直接当防泄密门禁）
node ~/.burnredact/bin/burnredact.js inspect 简历.pdf --fail-on-leak

# 字节级无损剥离照片全部 GPS / EXIF / AI 提示词
node ~/.burnredact/bin/burnredact.js scrub 照片.jpg -o 照片_干净版.jpg
```

---

基于 [MIT](LICENSE) 开源。如果它在你发简历、合同或照片前帮你避了一次社死或泄密，欢迎点一颗 **★ Star** 支持！
