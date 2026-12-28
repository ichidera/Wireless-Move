// Bundles the production web build into the Android WebView project and
// assembles an installable debug-signed APK for sideloading.
import { spawn } from 'node:child_process';
import { copyFile, cp, mkdir, readFile, rm, stat } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const VERSION_CODE_RADIX = 100;

export function versionToAndroidCode(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!match) return 1;
  const code =
    Number(match[1]) * VERSION_CODE_RADIX * VERSION_CODE_RADIX +
    Number(match[2]) * VERSION_CODE_RADIX +
    Number(match[3]);
  return Math.max(1, code);
}

function runGradle(androidDir, args) {
  const useShell = process.platform === 'win32' && !process.env.GRADLE_BIN;
  const command = process.env.GRADLE_BIN || 'gradle';
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, {
      cwd: androidDir,
      stdio: 'inherit',
      shell: useShell,
    });
    child.once('error', (error) => {
      rejectPromise(new Error(`Could not start Gradle (${command}): ${error.message}`));
    });
    child.once('exit', (code, signal) => {
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`Gradle failed (${signal ?? `exit code ${code}`}).`));
    });
  });
}

export async function buildAndroidApk(root = ROOT) {
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const version = pkg.version;
  const versionCode = versionToAndroidCode(version);
  const distDir = join(root, 'dist');

  try {
    await stat(join(distDir, 'index.html'));
  } catch {
    throw new Error('dist/index.html is missing. Run `npm run build` before packaging the APK.');
  }

  const androidDir = join(root, 'android');
  const wwwDir = join(androidDir, 'app', 'src', 'main', 'assets', 'www');
  await rm(wwwDir, { recursive: true, force: true });
  await mkdir(dirname(wwwDir), { recursive: true });
  await cp(distDir, wwwDir, { recursive: true });

  console.log(`Packaging Wireless Move v${version} (versionCode ${versionCode}) into Android APK…`);
  await runGradle(androidDir, [
    '--no-daemon',
    '--console=plain',
    'assembleDebug',
    `-PappVersionName=${version}`,
    `-PappVersionCode=${versionCode}`,
  ]);

  const builtApk = join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
  const versionedApk = join(distDir, `wireless-move-${version}.apk`);
  const stableApk = join(distDir, 'wireless-move-android.apk');
  await copyFile(builtApk, versionedApk);
  await copyFile(builtApk, stableApk);

  const info = await stat(stableApk);
  const sizeMb = (info.size / (1024 * 1024)).toFixed(1);
  console.log(`Android APK ready: ${relative(root, versionedApk)} (${sizeMb} MB)`);
  return stableApk;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  buildAndroidApk().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
