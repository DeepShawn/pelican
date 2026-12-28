# 环鹕赛 · Android 2.0 预发布版

[下载 APK](https://deepshawn.github.io/pelican/downloads/android-v2.0.0/Tour-de-Pelican-2.0.0.apk) · [SHA-256 校验文件](https://deepshawn.github.io/pelican/downloads/android-v2.0.0/SHA256SUMS.txt) · [版本记录](https://github.com/DeepShawn/pelican/releases/tag/android-v2.0.0)

**预发布版的已知问题**　Android 9 和 15 的 x86_64 软件模拟器都能安装 APK，但系统 WebView 的渲染进程在进入 3D 首页前退出。Android 9 上的独立 WebGL 画布测试也出现了同样的问题。目前没有实体手机验证结果。如果遇到画面中断，可以在提示中点“经典骑行”继续单机游戏。希望使用已发布的原生单机版，可保留 [Android 1.0](https://github.com/DeepShawn/pelican/releases/tag/android-v1.0.0)。不要为降级卸载游戏，卸载会清空本机存档。

在 Android 8.0 及以上设备上直接打开安装包。已安装 1.0 的玩家可覆盖升级，请保留旧版数据。包名为 `io.github.deepshawn.pelican`。完整版需要新版 Android System WebView、WebGL 2 和硬件加速。WebView 低于 84 时无法运行新版 3D 引擎。建议通过系统应用商店更新到设备支持的最新版本。首次启动、生成路线、单机比赛均可离线完成。

如果系统提示无法启动 3D 画面，可更新 WebView 后重试或点“经典骑行”玩原生单机版。运行时画面中断可用当前画质重试。只有手动选择“自动画质”才会重置画质偏好。

| 首页与氮气加速摩托车 | 手绘编辑器与落差设置 |
| --- | --- |
| ![完整版的骑行首页](../docs/android-full-home.jpg) | ![20 公里路线与 100000 米自定义落差](../docs/android-full-editor.jpg) |

上图使用安装包内置的游戏内容，在模拟手机视口的 Chromium 中截取。

## 画面和玩法

默认进入完整版。Android 原生界面负责应用生命周期、返回键、存档、剪贴板、照片导出和局域网连接。3D 画面与游戏界面由系统 WebView 在本机运行，游戏、字体和着色器随 APK 一起安装。完整版与[网页端](https://deepshawn.github.io/pelican/)使用同一份引擎源码、画质预设、地形生成、骑行物理和联机协议。

- **画质**　设置中可选自动、流畅、均衡、精致、极致。与网页版一样，自动模式会按设备能力调整分辨率。对比两端画面时请用相同的手动画质、时间和天气。实际帧率受设备影响。
- **路线**　首页点“绘制路线”，用手指画线，在海拔图拖动调坡。也可以输入自定义落差和 0.22 至 20 公里的水平里程，点“生成”。生成会替换线形，可以撤销。落差超过常规范围时，按完整高度计算坡度与重力，显示时会压缩超陡地形。坡面实际距离可能大于 20 公里。
- **比赛**　支持休闲、对手赛、计时、速降专项赛和联机。可使用 7 款载具、14 条内置路线、8 种地貌、道具对战、计时幽灵、拍照和明信片。双岛回廊与鹈鹕环线可切换水下隧道。
- **分享**　在编辑器复制分享链接。浏览器可直接打开，游戏里可以在选路线时粘贴链接或分享码。两端的本地存档独立。
- **升级**　沿用 1.0 的车辆、鹈鹕、配色、所选路线、时段、隧道与提示偏好。旧成绩和照片可以在相册的“1.0 骑行档案”查看。两版物理和计时规则不同，成绩单独保存。卸载或清除应用数据会删除本地存档。
- **经典骑行**　在首页的设置中选择“经典骑行”可打开保留的 Java 和 OpenGL ES 3.0 原生单机版。旧系统缺少 WebGL 2 时也可以从启动提示中打开。这个兼容模式保留 1.0 的画面和玩法，仅支持内置路线。右上角“返回完整版”可切回。

## 与朋友同场

**互联网直连**　双方选择“联机对抗 → 互联网直连”。一人新建房间，其他人输入房间码。房主可选自绘路线、圈数、道具和电脑对手，最多 8 名骑手。跨网络需要能连接 PeerJS 公共信令服务，连接质量取决于网络和防火墙。

**同一局域网**　在受信任的局域网电脑上运行仓库中的 `node server.mjs`。安卓玩家在“联机对抗 → 本机服务器”输入电脑的局域网 IPv4 地址和端口，例如 `192.168.1.8:8080`。电脑玩家用浏览器打开该服务器显示的网址。所有人选择同一种联机方式再输入房间码。此通道使用明文 WebSocket，只接受私有 IPv4 地址。单机游玩不需要启动服务器。

## 构建与验证

使用 Linux、Node.js 22 或更新版本、JDK 17 或 21、Android SDK Platform 35、Build Tools 35.0.0、zip、unzip 和 curl。设置 `ANDROID_HOME`。发布证书和密码文件须在仓库外保管。后续更新要沿用签名和包名，并递增 `versionCode`。

```sh
npm ci
npm run build
cd android
npm ci
export PELICAN_KEYSTORE=/private/path/release.p12
export PELICAN_PASSWORD_FILE=/private/path/password
export PELICAN_ALIAS=pelican
./build.sh
./test.sh
./test-parity/run.sh
# 在提供 Playwright 和 Chromium 的环境中运行
node test-parity/engine.mjs --p2p
adb install -r build/Tour-de-Pelican-2.0.0.apk
adb shell am start -W -n io.github.deepshawn.pelican/.RideActivity
```

`build.sh` 校验构建依赖，从 `src/main.js` 打包完整版。构建时替换 `src/core/platform.js`，接入 `android/platform.js`。原生宿主只允许内置页面调用受限接口，局域网请求单独走 Java 客户端。经典版由 `export.mjs` 生成模型和赛道数据，仅修改宿主或完整版时可用 `./build.sh --reuse-assets` 复用这些数据。

仓库根目录的 `npm test` 覆盖共享引擎。在本机有私有 IPv4 接口时，执行 `PELICAN_TEST_LAN_IP=本机地址 ./test-parity/run.sh` 可验证两位局域网客户端的收发与房主交接。移动端测试读取签名包的游戏内容，模拟系统接口。WebRTC 测试用本地信令交换连接信息，不使用公共服务器。
