#!/usr/bin/env bash

set -euo pipefail

BASE_SHA="${BASE_SHA:-HEAD^}"
REMOTE="${REMOTE:-origin}"

if [[ "$BASE_SHA" =~ ^0+$ ]] || ! git rev-parse --verify "$BASE_SHA^{commit}" >/dev/null 2>&1; then
  BASE_SHA=$(git hash-object -t tree /dev/null)
fi

git diff --quiet "$BASE_SHA" HEAD -- packages/*/package.json && {
  echo "No package version changes detected."
  exit 0
}

for package_json in packages/*/package.json; do
  package_dir=$(dirname "$package_json")
  package_key=$(basename "$package_dir")
  package_name=$(node -p "require('./$package_json').name")
  current_version=$(node -p "require('./$package_json').version")
  previous_version=$(git show "$BASE_SHA:$package_json" 2>/dev/null | node -e "let s=''; process.stdin.on('data', d => s += d).on('end', () => { try { console.log(JSON.parse(s).version) } catch { process.exit(0) } })")

  if [[ "$current_version" == "$previous_version" ]]; then
    continue
  fi

  tag_name="$package_key-v$current_version"
  if git rev-parse "$tag_name" >/dev/null 2>&1 || git ls-remote --exit-code --tags "$REMOTE" "refs/tags/$tag_name" >/dev/null 2>&1; then
    echo "Tag already exists: $tag_name"
    exit 1
  fi

  echo "Publishing $package_name@$current_version"
  test_script=$(node -p "const scripts = require('./$package_json').scripts || {}; scripts['test:run'] ? 'test:run' : scripts.test ? 'test' : ''")
  if [[ -n "$test_script" ]]; then
    pnpm --dir "$package_dir" "$test_script"
  fi
  pnpm --dir "$package_dir" build
  pnpm --dir "$package_dir" publish --access public --provenance --no-git-checks
  git tag -a "$tag_name" -m "发布 $package_name $current_version"
  git push "$REMOTE" "$tag_name"
done
