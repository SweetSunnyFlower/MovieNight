import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import { Platform } from 'react-native';
import { canInstallApk, validateApkMetadata, validateApkUrl } from '@/utils/apk-validation';

const APK_MIME_TYPE = 'application/vnd.android.package-archive';
const APK_DIRECTORY_NAME = 'app-updates';
const APK_FILE_PREFIX = 'movie-update';
const APK_FILE_EXTENSION = '.apk';
const FLAG_GRANT_READ_URI_PERMISSION = 1;
const FLAG_ACTIVITY_NEW_TASK = 0x10000000;

export type ApkDownloadProgress = {
  totalBytesWritten: number;
  totalBytesExpectedToWrite: number;
  progress: number | null;
};

type DownloadAndInstallApkOptions = {
  onProgress?: (progress: ApkDownloadProgress) => void;
  expectedSize?: number;
  expectedMd5?: string;
  version?: string;
};

function sanitizeVersionForFileName(version?: string) {
  const safe = (version ?? '').replace(/[^0-9A-Za-z._-]/g, '');
  return safe || 'unknown';
}

function getApkFileUri(version?: string) {
  if (!FileSystem.cacheDirectory) {
    throw new Error('无法访问应用缓存目录');
  }

  // 唯一文件名：部分系统安装器会按固定路径缓存旧的 APK 解析结果，
  // 复用同一个文件名会导致新版本被识别成旧版本。
  return `${FileSystem.cacheDirectory}${APK_DIRECTORY_NAME}/${APK_FILE_PREFIX}-${sanitizeVersionForFileName(
    version
  )}-${Date.now()}${APK_FILE_EXTENSION}`;
}

async function cleanupOldUpdateFiles(apkDir: string, currentFileName: string) {
  try {
    const entries = await FileSystem.readDirectoryAsync(apkDir);
    await Promise.all(
      entries
        .filter(
          (name) =>
            name !== currentFileName &&
            name.startsWith(APK_FILE_PREFIX) &&
            name.endsWith(APK_FILE_EXTENSION)
        )
        .map((name) =>
          FileSystem.deleteAsync(`${apkDir}${name}`, { idempotent: true }).catch(() => undefined)
        )
    );
  } catch {
    // 清理旧文件失败不影响本次更新。
  }
}

export async function downloadAndInstallApk(updateUrl: string, options: DownloadAndInstallApkOptions = {}) {
  if (!canInstallApk(Platform.OS)) {
    throw new Error('当前仅支持 Android 安装更新包');
  }
  validateApkUrl(updateUrl);

  const apkUri = getApkFileUri(options.version);
  const apkDir = apkUri.slice(0, apkUri.lastIndexOf('/') + 1);
  const apkFileName = apkUri.slice(apkDir.length);

  await FileSystem.makeDirectoryAsync(apkDir, { intermediates: true });
  await cleanupOldUpdateFiles(apkDir, apkFileName);

  const downloadTask = FileSystem.createDownloadResumable(updateUrl, apkUri, {}, (progressData) => {
    const { totalBytesExpectedToWrite, totalBytesWritten } = progressData;
    options.onProgress?.({
      totalBytesExpectedToWrite,
      totalBytesWritten,
      progress: totalBytesExpectedToWrite > 0 ? totalBytesWritten / totalBytesExpectedToWrite : null,
    });
  });

  const downloadResult = await downloadTask.downloadAsync();
  if (!downloadResult) {
    throw new Error('更新包下载已取消');
  }

  if (downloadResult.status < 200 || downloadResult.status >= 300) {
    throw new Error(`更新包下载失败：HTTP ${downloadResult.status}`);
  }

  const fileInfo = await FileSystem.getInfoAsync(downloadResult.uri, {
    md5: Boolean(options.expectedMd5),
  });
  if (!fileInfo.exists || fileInfo.isDirectory) {
    throw new Error('更新包写入失败');
  }
  validateApkMetadata(
    fileInfo.size,
    { size: options.expectedSize, md5: options.expectedMd5 },
    fileInfo.exists ? fileInfo.md5 : null
  );

  options.onProgress?.({
    totalBytesExpectedToWrite: 1,
    totalBytesWritten: 1,
    progress: 1,
  });

  const contentUri = await FileSystem.getContentUriAsync(downloadResult.uri);

  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: contentUri,
    type: APK_MIME_TYPE,
    flags: FLAG_GRANT_READ_URI_PERMISSION | FLAG_ACTIVITY_NEW_TASK,
  });
}
