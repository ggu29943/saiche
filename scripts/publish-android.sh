#!/usr/bin/env bash
# Called only after the size, signing certificate and APK version gates passed.
# GitHub has no atomic rename-swap API: preserve old bytes, stage and verify the
# new bytes first, then swap asset names in two metadata requests (never delete
# the previous release/asset). A failure restores the old name where possible.
set -euo pipefail

apk=$1
version=$(node -p "require('./package.json').version")
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
tag=latest-debug
title="极限线 v${version} 最新测试版（debug APK）"
notes="由提交 ${GITHUB_SHA::7} 自动构建。安卓 7 及以上可安装；调试签名，不能上架应用商店；安装前需在手机上允许「安装未知来源应用」。"
repo=$GITHUB_REPOSITORY

# First-ever release: no old asset to preserve. Never delete on a failed lookup.
if ! gh release view "$tag" --repo "$repo" >/dev/null 2>&1; then
  gh release create "$tag" "$apk" --repo "$repo" --prerelease --target "$GITHUB_SHA" --title "$title" --notes "$notes"
  exit
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
stage="apex-line-debug-v${version}-${GITHUB_SHA::12}-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}.apk"
backup="apex-line-debug-previous-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}.apk"
cp "$apk" "$work/$stage"
gh release upload "$tag" "$work/$stage" --repo "$repo"
mkdir "$work/verified"
gh release download "$tag" --pattern "$stage" --dir "$work/verified" --repo "$repo"
cmp "$apk" "$work/verified/$stage"

release_id=$(gh api "repos/$repo/releases/tags/$tag" --jq .id)
asset_id() {
  gh api --paginate "repos/$repo/releases/$release_id/assets?per_page=100" --jq ".[] | select(.name == \"$1\") | .id"
}
staged_id=$(asset_id "$stage")
old_id=$(asset_id apex-line-debug.apk)
[[ "$staged_id" =~ ^[0-9]+$ ]]
rename() {
  gh api --method PATCH "repos/$repo/releases/assets/$1" -f name="$2" --silent
}

# A versioned, verified copy remains downloadable under its name until the swap.
# Keep the previous asset under a separate name, including on reruns. Do not
# replace it or delete this release: recovery remains possible even after a
# runner dies. If the runner survives a failure, restore the alias immediately.
recover() {
  rc=$?
  if [[ "$rc" != 0 && -n "$old_id" ]]; then
    current=$(asset_id apex-line-debug.apk) || current=unknown
    if [[ -z "$current" ]]; then
      rename "$old_id" apex-line-debug.apk || echo "::error::Previous APK retained as $backup; restore the alias manually."
    fi
  fi
  rm -rf "$work"
  exit "$rc"
}
trap recover EXIT
if [[ -n "$old_id" ]]; then rename "$old_id" "$backup"; fi
if ! rename "$staged_id" apex-line-debug.apk; then
  # A transport error may occur after the server applied the rename. Refresh
  # before rolling back to avoid renaming an old asset over the new one.
  current=$(asset_id apex-line-debug.apk) || current=unknown
  if [[ "$current" == "$staged_id" ]]; then
    echo "Stable alias already switched despite response error."
  else
    echo "::error::New verified APK retained as $stage; previous APK retained as $backup if present."
    exit 1
  fi
fi

# Confirm the stable alias downloads the verified APK. A release metadata error
# must not destroy either asset. Mirror workflow reads the APK version itself.
mkdir "$work/stable"
gh release download "$tag" --pattern apex-line-debug.apk --dir "$work/stable" --repo "$repo"
cmp "$apk" "$work/stable/apex-line-debug.apk"
gh release edit "$tag" --repo "$repo" --title "$title" --notes "$notes"
