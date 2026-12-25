#!/usr/bin/env bash
# Build APK release Jatahku (bertanda tangan) memakai toolchain lokal di .toolchain/
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

export JAVA_HOME="$ROOT/.toolchain/jdk-21.0.13.1+2"
export PATH="$JAVA_HOME/bin:$PATH"
export ANDROID_HOME="$ROOT/.toolchain/android-sdk"
export GRADLE_USER_HOME="$ROOT/.toolchain/gradle-home"

echo "[1/3] Sync aset web -> Android"
npx cap sync android

echo "[2/3] Build release APK"
cd android
./gradlew assembleRelease --no-daemon --console=plain

echo "[3/3] Salin APK ke folder dist/"
cd "$ROOT"
mkdir -p dist
VER="$(grep -m1 'versionName' android/app/build.gradle | sed -E 's/.*"([^"]+)".*/\1/')"
cp android/app/build/outputs/apk/release/app-release.apk "dist/Jatahku-v${VER}.apk"
ls -lh "dist/Jatahku-v${VER}.apk"
