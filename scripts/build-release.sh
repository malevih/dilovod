#!/usr/bin/env bash
# The folder that goes to the server on a USB stick: images as files, compose, the wizard.
#
#   scripts/build-release.sh            # GitHub Actions (release.yml) after CI on main,
#                                       # or by hand on a Mac/Linux with Docker running
#   -> dist/dilovod-<version>/ and dist/dilovod-<version>.zip
#
# Since 1.5.4 GitHub builds it: download the zip from the repository's Releases page on any
# computer. Building it on Windows is not supported (no zip/sha256sum in Git Bash).
#
# Needs Go (relay/, 1.6.3). Images are built for linux/amd64 (the server), whatever the Mac is.
# Put «Docker Desktop Installer.exe» into the release's installers\ by hand (it is ~600 MB
# and has its own licence), or copy the folder from the previous release.
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(sed -n 's/^version = "\(.*\)"/\1/p' backend/pyproject.toml | head -1)
[[ -n "$version" ]] || { echo "no version in backend/pyproject.toml" >&2; exit 1; }
[[ -z "$(git status --porcelain)" ]] || { echo "commit or stash your changes first" >&2; exit 1; }
out="dist/dilovod-$version"
postgres="postgres:17-alpine"

echo "dilovod $version -> $out"
rm -rf "$out" "$out.zip"
mkdir -p "$out/images" "$out/installers" "$out/relay"

docker buildx build --platform linux/amd64 --load -t "dilovod-api:$version" backend
docker buildx build --platform linux/amd64 --load -t "dilovod-web:$version" frontend
docker pull --platform linux/amd64 "$postgres"

# 1.6.3 (ADR-0035): the relay that keeps the visitor's address, a Windows program without
# a console window. Go builds it for Windows from any machine.
(cd relay && GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath \
  -ldflags "-s -w -H windowsgui -X main.version=$version" -o "../$out/relay/dilovod-relay.exe" .)
# 0.9.5: dilovod.exe, what a person double-clicks: opens start.ps1 without a console window
(cd relay && GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath \
  -ldflags "-s -w -H windowsgui" -o "../$out/dilovod.exe" ./panel)

docker save -o "$out/images/dilovod-api.tar" "dilovod-api:$version"
docker save -o "$out/images/dilovod-web.tar" "dilovod-web:$version"
docker save -o "$out/images/postgres.tar" "$postgres"
echo "$version" > "$out/images/version.txt"

cp deploy/compose.yaml deploy/start.cmd deploy/start.ps1 deploy/dilovod-app.ico "$out/"
cp docs/paths.md "$out/paths.md"
printf '%s\r\n' \
  'Сюди покладіть «Docker Desktop Installer.exe» для сервера, де Docker ще не встановлений.' \
  'Майстер встановлення запустить його кнопкою «Встановити Docker Desktop».' \
  > "$out/installers/README.txt"

# sha256sum on Linux (GitHub), shasum on a Mac: the same file format
if command -v sha256sum >/dev/null; then sum=(sha256sum); else sum=(shasum -a 256); fi
(cd "$out" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 "${sum[@]}" > SHA256SUMS)
(cd dist && zip -qr "dilovod-$version.zip" "dilovod-$version")
du -sh "$out" "$out.zip"
echo "Done. On the server: unpack anywhere, run dilovod.exe: it moves itself into <data>\\program (docs/paths.md)."
