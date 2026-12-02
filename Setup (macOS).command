#!/bin/bash
# Circle Chase on a Mac: double-click this file. It does everything, from a fresh clone to the app
# open in your browser:
#   1. Node.js: uses this Mac's own Node if it is recent enough, otherwise downloads the official
#      one into .tools/node inside this folder (no admin password, nothing installed system-wide).
#   2. Packages: installs them (npm ci) the first time, and again whenever package-lock.json changes.
#   3. Starts the local database (Convex) and the app, then opens http://localhost:5173.
# Later double-clicks skip what is already done and just start it. Leave the window open while you
# use the app; close it or press Ctrl+C to stop.

cd "$(dirname "$0")" || exit 1
NODE_MAJOR=26
NODE_DIST="https://nodejs.org/dist/latest-v$NODE_MAJOR.x"
LOCAL_NODE="$PWD/.tools/node"

stop() {
	echo
	echo "Setup stopped: $*"
	echo
	read -r -p "Press Enter to close this window. " _
	exit 1
}

# The packages accept Node 22.17+ (22.x), 24.x or 26 and later.
node_ok() {
	"$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit((a===22&&b>=17)||a===24||a>=26?0:1)' >/dev/null 2>&1
}

install_node() {
	case "$(uname -m)" in
		arm64) arch=arm64 ;;
		x86_64) arch=x64 ;;
		*) stop "this Mac's processor ($(uname -m)) is not supported." ;;
	esac
	echo "Downloading Node.js $NODE_MAJOR (about 50 MB) into .tools/node..."
	sums=$(curl -fsSL "$NODE_DIST/SHASUMS256.txt") || stop "could not reach nodejs.org. Check the internet connection."
	line=$(printf '%s\n' "$sums" | grep -E " node-v[0-9.]+-darwin-$arch\.tar\.gz$" | head -n 1)
	[ -n "$line" ] || stop "nodejs.org has no Node $NODE_MAJOR for darwin-$arch."
	hash=${line%% *}
	file=${line##* }
	mkdir -p .tools || stop "could not create the .tools folder."
	rm -rf ".tools/$file" ".tools/${file%.tar.gz}" "$LOCAL_NODE"
	curl -fL --progress-bar -o ".tools/$file" "$NODE_DIST/$file" || stop "the Node.js download failed."
	[ "$(shasum -a 256 ".tools/$file" | cut -d ' ' -f 1)" = "$hash" ] || stop "the Node.js download is damaged (checksum mismatch). Run this again."
	tar -xzf ".tools/$file" -C .tools || stop "could not unpack Node.js."
	mv ".tools/${file%.tar.gz}" "$LOCAL_NODE" && rm -f ".tools/$file"
}

echo "Circle Chase setup ($(pwd))"
echo

# 1. Node.js
if [ -x "$LOCAL_NODE/bin/node" ] && node_ok "$LOCAL_NODE/bin/node"; then
	export PATH="$LOCAL_NODE/bin:$PATH"
elif command -v node >/dev/null 2>&1 && node_ok "$(command -v node)"; then
	:
else
	install_node
	export PATH="$LOCAL_NODE/bin:$PATH"
	node_ok "$LOCAL_NODE/bin/node" || stop "the downloaded Node.js does not run on this Mac."
fi
echo "Node.js $(node -v) ($(command -v node))"

# 2. Packages
if [ ! -f node_modules/.package-lock.json ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
	echo "Installing packages (a minute or two the first time)..."
	npm ci --no-audit --no-fund || stop "installing the packages failed. The reason is in the lines above."
fi

# 3. Database and app, until this window closes.
echo
node scripts/start.mjs "$@" || stop "the database or the app stopped. The reason is in the lines above."
