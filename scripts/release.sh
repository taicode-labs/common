#!/usr/bin/env bash

set -euo pipefail

if [[ $# -ne 1 || ! "$1" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z]+(\.[0-9A-Za-z]+)*)?$ ]]; then
  echo "Usage: $0 <version>"
  echo "Example: $0 3.2.0"
  echo "Example (prerelease, 发到 beta dist-tag): $0 4.0.0-beta.1"
  exit 1
fi

version="$1"
tag_name="v$version"

if [[ "$(git branch --show-current)" != "main" ]]; then
  echo "Error: releases must be created from main"
  exit 1
fi

if [[ -n "$(git status --short)" ]]; then
  echo "Error: working tree is not clean"
  exit 1
fi

# 所有公开包必须与 Release 使用同一版本。
for package_name in base core web server command skills; do
  if [[ "$package_name" == "skills" ]]; then
    package_dir="skills"
  else
    package_dir="packages/$package_name"
  fi
  package_version=$(node -p "require('./$package_dir/package.json').version")
  if [[ "$package_version" != "$version" ]]; then
    echo "Error: $package_dir/package.json is $package_version, expected $version"
    exit 1
  fi
done

git fetch origin main --tags

if [[ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]]; then
  echo "Error: HEAD must match origin/main"
  exit 1
fi

if git rev-parse "$tag_name" >/dev/null 2>&1; then
  echo "Error: tag already exists: $tag_name"
  exit 1
fi

if ! command -v gh >/dev/null 2>&1; then
  echo "Error: GitHub CLI (gh) is required"
  exit 1
fi

release_args=(
  --target main
  --title "Common $version"
  --generate-notes
)

# 预发布版本标记为 prerelease，且发布流水线会把它发到独立 dist-tag（不占用 latest）。
if [[ "$version" == *-* ]]; then
  release_args+=(--prerelease)
fi

gh release create "$tag_name" "${release_args[@]}"

echo "Release $tag_name created. GitHub Actions will publish the public packages."
