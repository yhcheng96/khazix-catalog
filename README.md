# 卡兹克内容分类目录

这是 [@Khazix0918](https://x.com/Khazix0918)（卡兹克）公开发帖的分类浏览站点。页面按「体裁 × 主题」筛选，数据来自 `data/catalog.json`。

在线地址（GitHub Pages 启用后）：[https://yhcheng96.github.io/khazix-catalog/](https://yhcheng96.github.io/khazix-catalog/)

仓库：[https://github.com/yhcheng96/khazix-catalog](https://github.com/yhcheng96/khazix-catalog)

## 本地预览

不要直接双击打开 `index.html`。浏览器在 `file://` 下通常无法读取 JSON。

```bash
git clone https://github.com/yhcheng96/khazix-catalog.git
cd khazix-catalog
python3 -m http.server 4173 --bind 127.0.0.1
```

然后打开 [http://127.0.0.1:4173/](http://127.0.0.1:4173/)。也可以运行 `./serve.sh`。

## 试听与换声

打开[线上朗读音色](https://yhcheng96.github.io/khazix-catalog/#voices)或[本机预览](http://127.0.0.1:4173/#voices)。页面顶部的声波按钮和 AI 总结中的播放控件都能打开这个面板。

- 点彩色播放键试听本机样音，点名称切换。关闭面板会恢复此前正在播放的内容。切换会从当前段开头重新生成，暂停时换声要等点击继续才会生成。总结、问题和回答共用同一选择。
- 总结开头有可朗读的文字后即可点播放，余下文字会随生成进度自动接上。只有点击朗读才开始合成。界面中的「首声」从开始合成计到浏览器开始播放，「总结用时」单独计算。较短的首段有助于更早开口，长文可能会多发几次分段请求。
- 在「连接设置」里分别填写需要的密钥。音色、语速与 Worker 地址保存在当前浏览器。两把密钥单独决定是否记住，未勾选的只在当前页面内使用。在线合成按服务账户计费，最多预取下一段。已发出的请求即使取消也可能计费。
- 火山方舟直连 [Seed-Audio 1.5](https://docs.volcengine.com/docs/ark/seed-audio-1-5?lang=zh)，按段生成并预加载下一段音频。家常和爽朗默认分别使用小何和知性灿灿的女声音色，配合各自的风格提示词。方舟 Vivi 使用预置女声，初代旁白保留原站语气并指定女声。没有样音时点星形按钮可查看在线试读说明，确认计费才会生成试听。
- 豆包 Vivi 和小何通过自己的 [Cloudflare Worker](cloudflare-worker.js) 转发至 [豆包语音合成 2.0](https://docs.volcengine.com/docs/doubao-voice/http-chunked-sse-unidirectional-streaming-v3?lang=zh)。支持 MP3 流式播放的浏览器可在首段接收过程中开始播放，其他浏览器等短段到齐后播放。使用[豆包语音控制台](https://console.volcengine.com/speech/new)的密钥和受信任的 HTTPS 地址。原有 Worker 不需要升级。
- 选择「导入样音」并打开本机的 `方舟样音包.json`。导入和播放录音不联网，样音保存在当前浏览器，点「移除样音」可删除。使用家常或爽朗在线朗读时，每段请求会把对应参考声和正文发给方舟。Vivi 样音仅用于试听。
- 样音包是一个 JSON 对象，`home`、`bright`、`vivi` 三项分别存放各自 MP3 的纯 Base64 字符串。每段 2–30 秒，最多 500 KB。仅使用有权使用的素材。仅本机回环地址会自动尝试读取 `audio/local/方舟样音包.json`。该目录和样音包均不提交到 Git。

## 谁改哪里

- `data/catalog.json`：由监控自动更新，**不要手改**标题、摘要、分类或条目内容。
- `taxonomy.md`：体裁和主题的定义，改分类规则时看这份。
- `index.html`、`css/app.css`、`js/app.js`、`js/speech.js`：前端页面，可用本地 Codex 继续改筛选、样式和交互。

前端会直接读取 `data/catalog.json` 里的统计、定义和条目。更新数据后刷新页面即可，不必改 HTML。

## 网站图标

- `icons/brand.svg`：紫蓝渐变星形原稿，同时用于浏览器图标。
- `icons/favicon-32.png`：32 × 32 浏览器备用图标。
- `icons/apple-touch-icon.png`：180 × 180、不透明的正方形 PNG，用于 iPhone「添加到主屏幕」。圆角由系统处理。

更换图案时更新这些文件，并同步更新 `index.html` 对应图标链接的版本参数。已添加的 iPhone 主屏幕图标可能保留旧缓存；发布后在 Safari 重新打开网站，再添加到主屏幕。

## 用 Codex 接着改

把本仓库拉到本地后，在项目根目录打开 Codex，并让它先读 `AGENTS.md`。它应只改前端，不改 `data/`。

## 开启 GitHub Pages

代码推到 `main` 后：

1. 打开仓库的 Settings → Pages。
2. Build and deployment 的 Source 选 **GitHub Actions**。
3. 如首次部署需要批准 `github-pages` 环境，在 Actions 或 Environments 里点批准。
4. 稍等一两分钟，打开 [https://yhcheng96.github.io/khazix-catalog/](https://yhcheng96.github.io/khazix-catalog/)。

本仓库已包含 `.github/workflows/pages.yml`。若你更想用「Deploy from a branch」，也可选 `main` 分支的根目录 `/`。
