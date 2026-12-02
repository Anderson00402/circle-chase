#!/usr/bin/env bash
# Circle Chase on Linux: double-click this file (choose "Run" or "Run as a program" if your file
# manager asks), or run it from a terminal. It does everything, from a fresh clone to the app open
# in your browser:
#   1. Node.js: uses this computer's own Node if it is recent enough, otherwise downloads the
#      official one into .tools/node inside this folder (no sudo, nothing installed system-wide).
#   2. Packages: installs them (npm ci) the first time, and again whenever package-lock.json changes.
#   3. Starts the local database (Convex) and the app, then opens http://localhost:5173.
# Later runs skip what is already done and just start it. Leave the window open while you use the
# app; close it or press Ctrl+C to stop.

cd "$(dirname "$(readlink -f "$0")")" || exit 1

# Double-clicked from a file manager there is no terminal to show progress or to close to stop it,
# so open one and run this script inside it.
if [ ! -t 1 ] && [ -z "${CIRCLE_CHASE_IN_TERMINAL:-}" ] && { [ -n "${DISPLAY:-}" ] || [ -n "${WAYLAND_DISPLAY:-}" ]; }; then
	export CIRCLE_CHASE_IN_TERMINAL=1
	self="$PWD/$(basename "$0")"
	quoted=$(printf '%q' "$self")
	for term in gnome-terminal konsole xfce4-terminal mate-terminal tilix lxterminal kitty alacritty x-terminal-emulator xterm; do
		command -v "$term" >/dev/null 2>&1 || continue
		case "$term" in
			gnome-terminal) exec gnome-terminal -- bash "$self" "$@" ;;
			xfce4-terminal | mate-terminal) exec "$term" -x bash "$self" "$@" ;;
			tilix | lxterminal) exec "$term" -e "bash $quoted" ;;
			kitty) exec kitty bash "$self" "$@" ;;
			*) exec "$term" -e bash "$self" "$@" ;;
		esac
	done
	# No terminal found: carry on without one.
fi

# Node 26 first. Some of its Linux builds need a system library (libatomic) that minimal systems
# lack and only root could install, so Node 24, which the packages also accept, is the fallback.
NODE_MAJORS="26 24"
LOCAL_NODE="$PWD/.tools/node"

stop() {
	echo
	echo "Setup stopped: $*"
	echo
	if [ -t 0 ]; then read -r -p "Press Enter to close this window. " _; fi
	exit 1
}

# The packages accept Node 22.17+ (22.x), 24.x or 26 and later.
node_ok() {
	"$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit((a===22&&b>=17)||a===24||a>=26?0:1)' >/dev/null 2>&1
}

download() { # url file
	if command -v curl >/dev/null 2>&1; then
		curl -fL --progress-bar -o "$2" "$1"
	elif command -v wget >/dev/null 2>&1; then
		wget -q --show-progress -O "$2" "$1"
	else
		stop "neither curl nor wget is installed, so Node.js cannot be downloaded. Install curl and run this again."
	fi
}

install_node() { # major
	NODE_MAJOR=$1
	NODE_DIST="https://nodejs.org/dist/latest-v$NODE_MAJOR.x"
	case "$(uname -m)" in
		x86_64 | amd64) arch=x64 ;;
		aarch64 | arm64) arch=arm64 ;;
		*) stop "this computer's processor ($(uname -m)) is not supported." ;;
	esac
	echo "Downloading Node.js $NODE_MAJOR (about 50 MB) into .tools/node..."
	mkdir -p .tools || stop "could not create the .tools folder."
	download "$NODE_DIST/SHASUMS256.txt" .tools/SHASUMS256.txt 2>/dev/null || stop "could not reach nodejs.org. Check the internet connection."
	line=$(grep -E " node-v[0-9.]+-linux-$arch\.tar\.gz$" .tools/SHASUMS256.txt | head -n 1)
	rm -f .tools/SHASUMS256.txt
	[ -n "$line" ] || stop "nodejs.org has no Node $NODE_MAJOR for linux-$arch."
	hash=${line%% *}
	file=${line##* }
	rm -rf ".tools/$file" ".tools/${file%.tar.gz}" "$LOCAL_NODE"
	download "$NODE_DIST/$file" ".tools/$file" || stop "the Node.js download failed."
	if command -v sha256sum >/dev/null 2>&1; then
		actual=$(sha256sum ".tools/$file" | cut -d ' ' -f 1)
	else
		actual=$(shasum -a 256 ".tools/$file" | cut -d ' ' -f 1)
	fi
	[ "$actual" = "$hash" ] || stop "the Node.js download is damaged (checksum mismatch). Run this again."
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
	for major in $NODE_MAJORS; do
		install_node "$major"
		node_ok "$LOCAL_NODE/bin/node" && break
		echo "Node.js $major does not run on this computer:"
		"$LOCAL_NODE/bin/node" -v 2>&1 | head -n 2
		rm -rf "$LOCAL_NODE"
	done
	[ -x "$LOCAL_NODE/bin/node" ] || stop "no downloaded Node.js runs on this computer (it needs glibc; Alpine and other musl systems are not supported)."
	export PATH="$LOCAL_NODE/bin:$PATH"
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
