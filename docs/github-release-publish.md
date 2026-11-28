# 构建并发布 Android APK 到 GitHub Release

本文适用于在当前 macOS 开发机上升级版本、构建正式 APK，并发布到：

```text
https://github.com/SweetSunnyFlower/MovieNight/releases
```

下文用 `vX.Y.Z` 表示新版本号，例如 `v1.1.7`。

## 1. 前提

确认以下命令可用：

```bash
node --version
npm --version
git --version
gh --version
```

确认 GitHub CLI 已登录正确账号：

```bash
gh auth status
```

账号需要有仓库的 `repo` 权限。

## 2. 修改版本号

当前版本号需要在这几个位置保持一致：

- `package.json`
- `package-lock.json`
- `app.json` 的 `expo.version`
- `app.json` 的 `expo.android.versionCode`
- `android/app/build.gradle` 的 `versionCode`
- `android/app/build.gradle` 的 `versionName`

`package.json` 和 `package-lock.json` 可以一起更新：

```bash
npm version X.Y.Z --no-git-tag-version
```

例如：

```bash
npm version 1.1.7 --no-git-tag-version
```

然后同步修改 `app.json`：

```json
{
  "expo": {
    "version": "1.1.7",
    "android": {
      "versionCode": 11
    }
  }
}
```

同步修改 `android/app/build.gradle`：

```gradle
versionCode 11
versionName "1.1.7"
```

每次发布 `versionCode` 必须递增，不能只修改 `versionName`。

## 3. 测试与构建正式 APK

运行测试：

```bash
npm test
npx tsc --noEmit
npm run lint
```

构建正式 APK：

```bash
npm run assemble:android:release:prod
```

构建产物位置：

```text
/Users/flower/LibreTV-App/android/app/build/outputs/apk/release/app-release.apk
```

## 4. 校验 APK

定义路径：

```bash
APK="/Users/flower/LibreTV-App/android/app/build/outputs/apk/release/app-release.apk"
AAPT2="$HOME/Library/Android/sdk/build-tools/37.0.0/aapt2"
APKSIGNER="$HOME/Library/Android/sdk/build-tools/37.0.0/apksigner"
```

确认包名和版本号：

```bash
"$AAPT2" dump badging "$APK" | head -1
```

输出中应包含：

```text
package: name='com.vexai.movie' versionCode='11' versionName='1.1.7'
```

确认 APK 已签名：

```bash
"$APKSIGNER" verify --print-certs "$APK"
```

确认签名证书与旧版本一致。Android 只有签名一致时才能覆盖安装和 App 内升级。

计算 SHA-256：

```bash
shasum -a 256 "$APK"
```

## 5. 准备 Release 文件名

不要把构建产物直接命名为 `app-release.apk` 上传，先复制成带版本号的文件：

```bash
VERSION="1.1.7"
TAG="v${VERSION}"
RELEASE_APK="/tmp/Movie-Night-v${VERSION}.apk"

cp "$APK" "$RELEASE_APK"
```

最终附件名会是：

```text
Movie-Night-v1.1.7.apk
```

## 6. 提交并推送版本号

先提交版本修改：

```bash
git add package.json package-lock.json app.json android/app/build.gradle
git commit -m "release: v${VERSION}"
git push origin main
```

如果本次还修改了其他源码，需要把对应文件一起加入提交。

## 7. 编写 Release Notes

在临时目录创建说明文件：

```bash
cat > /tmp/release-notes.md <<EOF
## 更新内容

- 修复问题 A
- 优化功能 B

## 版本信息

- 包名：com.vexai.movie
- 版本：${VERSION} / versionCode 11
- 架构：arm64-v8a
- SHA-256：$(shasum -a 256 "$RELEASE_APK" | awk '{print $1}')
- 与旧版本使用相同签名，可覆盖升级
EOF
```

## 8. 使用 GitHub CLI 创建 Release

执行：

```bash
gh release create "$TAG" "$RELEASE_APK" \
  --target main \
  --title "Movie Night ${TAG}" \
  --latest \
  --notes-file /tmp/release-notes.md
```

参数说明：

- `"$TAG"`：创建 Git 标签，例如 `v1.1.7`。
- `"$RELEASE_APK"`：作为 Release 附件上传，不会提交到 Git 仓库。
- `--target main`：标签指向当前 `main`。
- `--latest`：把该版本设为 Latest Release。
- `--notes-file`：读取 Release 更新说明。

成功后会输出类似：

```text
https://github.com/SweetSunnyFlower/MovieNight/releases/tag/v1.1.7
```

## 9. 验证 Release

查看 Release 和附件：

```bash
gh release view "$TAG" \
  --json tagName,isDraft,isPrerelease,url,assets \
  --jq '{
    tagName,
    isDraft,
    isPrerelease,
    url,
    assets: [.assets[] | {name, size, digest, url}]
  }'
```

检查线上 APK 下载地址：

```bash
curl -I -L \
  "https://github.com/SweetSunnyFlower/MovieNight/releases/download/${TAG}/Movie-Night-${TAG}.apk"
```

正常结果应包含：

```text
HTTP/2 200
content-type: application/vnd.android.package-archive
```

## 10. 手动浏览器上传方式

不使用 CLI 时，也可以在浏览器操作：

1. 打开 <https://github.com/SweetSunnyFlower/MovieNight/releases>。
2. 点击 `Draft a new release`。
3. 输入新标签，例如 `v1.1.7`。
4. Target 选择 `main`。
5. 填写 Release 标题和说明。
6. 在附件区域上传 `Movie-Night-v1.1.7.apk`。
7. 点击 `Publish release`。

不要上传未签名的 APK。

## 11. 已有 Release 补传附件

如果 Release 已创建但 APK 漏传：

```bash
gh release upload "$TAG" "$RELEASE_APK"
```

附件已存在且需要覆盖：

```bash
gh release upload "$TAG" "$RELEASE_APK" --clobber
```

正式发布后不建议静默覆盖同版本 APK。已经更新的用户不会再次收到同版本更新，正确做法是递增版本号并发布新 Release。

## 12. App 版本接口缓存

服务端 GitHub Release 缓存默认是 5 分钟。新 Release 刚发布后，以下接口可能短时间仍返回旧版本：

```bash
curl -sS https://movie.vexai.cn/api/app/version | jq .
```

等待缓存过期，或重启服务：

```bash
pm2 restart movie-night-admin --update-env
```

## 13. 常见问题

### `HTTP 422: target_commitish is invalid`

改用分支名作为目标：

```bash
gh release create "$TAG" "$RELEASE_APK" --target main
```

### App 下载后无法打开系统安装器

确认 APK 清单包含：

```xml
<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES"/>
```

安装时还需要允许 Movie Night“安装未知应用”。

### 新版本无法覆盖安装

通常是签名不一致。比对新旧 APK：

```bash
"$APKSIGNER" verify --print-certs old.apk
"$APKSIGNER" verify --print-certs new.apk
```

两个 APK 的证书 SHA-256 必须一致。
