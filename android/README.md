# 环鹕赛 · Android 单机版

[下载安装包](https://deepshawn.github.io/pelican/downloads/android-v1.0.0/Tour-de-Pelican-1.0.0.apk) · [版本记录和校验文件](https://github.com/DeepShawn/pelican/releases/tag/android-v1.0.0)

支持 Android 8.0 及以上、OpenGL ES 3.0，横屏游玩。包名为 `io.github.deepshawn.pelican`。APK 内置单机所需的数据，不需要联网或申请存储权限。下载后用系统安装程序打开。请使用项目官网的下载链接，可用 [SHA256SUMS.txt](https://deepshawn.github.io/pelican/downloads/android-v1.0.0/SHA256SUMS.txt) 校验文件。

| 首页 | 双岛回廊 · 氮气加速摩托车 |
| --- | --- |
| ![模拟器里的原生首页](../docs/android-home.png) | ![模拟器里的骑行视角](../docs/android-ride.png) |

## 开始骑行

- **选车**　首页进入车库，左右拖动右侧的模型可旋转预览。有 4 款动力车和 3 款自行车，可切换 6 种鹈鹕、8 种涂装。
- **选路线**　点击首页路线名，选择 14 条内置路线之一。双岛回廊和鹈鹕环线可开启水下隧道。速降模式提供金野飞驰和雪线坠海。
- **操作**　默认自动给油，左侧滑动转向，右侧长按加速或刹车。轻点扑翼键起跳，空中再次按住可连续扑翼。设置里可以切换手动给油。
- **比赛**　休闲模式可自由骑行，竞速模式与 3 名电脑骑手同场，计时和速降模式按路线、车型记录个人最佳时间。右上角可切换跟随视角、自动骑行或回正。
- **明信片**　每条路线设有 5 个取景点。到达时自动拍照，重访同一取景点会替换旧照片。可以在设置中关闭拍照提示。

当前版本采用原生转向辅助和独立渲染，画面与操控和网页版本有所区别。联机、路线编辑与分享、手绘及自定义落差、道具对战和幽灵回放仍在[网页版](https://deepshawn.github.io/pelican/)提供。两个版本不互通存档。清除应用数据或卸载会移除本机存档。

## 实现与构建

运行时使用 Android Activity、Canvas、GLSurfaceView、OpenGL ES 3.0 和 AudioTrack。构建时由 `export.mjs` 读取仓库中的模型、骨骼动画、车辆参数、赛道和地形生成器。安装包内只有 Android 字节码、资源、二进制模型和着色器，不包含 WebView、HTML 或 JavaScript 引擎。

使用 Linux、Node.js 22、JDK 17 或 21、Android SDK Platform 35、Build Tools 35.0.0、zip、curl。设置 `ANDROID_HOME`。在仓库根目录执行以下命令。

```sh
npm ci
cd android
npm ci
node export.mjs
./test.sh
```

测试脚本首次运行会下载并校验 JVM 用的 org.json。它验证每帧的头部和下颌姿态，覆盖 7 款载具和 16 份路线数据组成的 112 次模拟完赛，并检查刹车、动力和扑翼。

### 发布包

签名文件和密码文件必须在仓库之外保管。已安装用户更新需要沿用发布密钥、保持包名并提高 AndroidManifest.xml 中的 versionCode。更新版本号时也要同步修改安装包文件名和设置页的版本文字。

```sh
export PELICAN_KEYSTORE=/private/path/release.p12
export PELICAN_PASSWORD_FILE=/private/path/password
export PELICAN_ALIAS=pelican
./build.sh
adb install -r build/Tour-de-Pelican-1.0.0.apk
adb shell am start -W -n io.github.deepshawn.pelican/.RideActivity
```

`build.sh` 自动导出资源、编译 Java、生成 DEX、打包、对齐并验证签名。仅修改 Java 或着色器时，可用 `./build.sh --reuse-assets` 复用之前导出的模型和地图。
