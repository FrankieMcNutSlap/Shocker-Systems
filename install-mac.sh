#!/bin/bash
# Shocker Chess for Mac: installs "Shocker Chess.app" into your Applications folder.
#
# Easiest: open the Terminal app, paste this line and press Return:
#   curl -fsSL https://raw.githubusercontent.com/FrankieMcNutSlap/Shocker-Systems/claude/chess-bot-learning-coach-uctkkb/install-mac.sh | bash
#
# Or run it from a downloaded copy of the project:  bash install-mac.sh
# Remove it again with:  bash install-mac.sh --uninstall   (your games are kept in ~/.shocker-chess)
#
# Needs Python 3.8+ (Apple's free Command Line Tools include it; the script offers to install them).
set -euo pipefail

BRANCH="claude/chess-bot-learning-coach-uctkkb"
REPO_ZIP="https://github.com/FrankieMcNutSlap/Shocker-Systems/archive/refs/heads/$BRANCH.zip"
SUPPORT="$HOME/Library/Application Support/Shocker Chess"
APP_NAME="Shocker Chess.app"

note() { printf '%s\n' "$*"; }
popup() { command -v osascript >/dev/null 2>&1 && osascript -e "display dialog \"$1\" buttons {\"OK\"} default button 1 with title \"Shocker Chess\"" >/dev/null 2>&1 || true; }

if [ "$(uname -s)" != "Darwin" ] && [ -z "${SHOCKER_MAC_TEST:-}" ]; then
  note "This installer is for macOS. On Linux use install.sh, on Windows install.ps1."
  exit 1
fi

if [ "${1:-}" = "--uninstall" ]; then
  pkill -f "python[0-9.]* -m shocker_chess" 2>/dev/null || true
  rm -rf "/Applications/$APP_NAME" "$HOME/Applications/$APP_NAME" "$SUPPORT"
  note "Shocker Chess removed. Your games and progress are still in ~/.shocker-chess (delete that folder to forget everything)."
  exit 0
fi

# ---- Python
find_python() {
  local c
  for c in /opt/homebrew/bin/python3 /usr/local/bin/python3 /Library/Frameworks/Python.framework/Versions/3.*/bin/python3; do
    if [ -x "$c" ] && "$c" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)' 2>/dev/null; then echo "$c"; return 0; fi
  done
  # /usr/bin/python3 is only a placeholder until Apple's Command Line Tools are installed
  if { [ -n "${SHOCKER_MAC_TEST:-}" ] || xcode-select -p >/dev/null 2>&1; } && /usr/bin/python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)' 2>/dev/null; then
    echo /usr/bin/python3; return 0
  fi
  return 1
}
if ! PY="$(find_python)"; then
  note ""
  note "Shocker Chess needs Python, which is free."
  note "A window will now ask to install Apple's Command Line Tools (it includes Python)."
  note "Click Install, wait until it says it's done (a few minutes), then run this installer again."
  note "(Alternatively, install Python from https://www.python.org/downloads/ and run this again.)"
  popup "Shocker Chess needs Python. Click Install in the next window, wait for it to finish, then run the installer again."
  xcode-select --install 2>/dev/null || true
  exit 1
fi
note "Using Python: $PY"

# ---- the app's files: this folder if it is a copy of the project, otherwise download them
SRC=""
HERE="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || true)"
if [ -n "$HERE" ] && [ -d "$HERE/shocker_chess/static" ]; then
  SRC="$HERE"
else
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  note "Downloading Shocker Chess…"
  curl -fsSL "$REPO_ZIP" -o "$TMP/shocker.zip"
  (cd "$TMP" && unzip -q shocker.zip)
  SRC="$(find "$TMP" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
fi
VERSION="$("$PY" -c "import re,sys; print(re.search(r'__version__ = \"([^\"]+)\"', open(sys.argv[1]).read()).group(1))" "$SRC/shocker_chess/__init__.py")"

pkill -f "python[0-9.]* -m shocker_chess" 2>/dev/null || true   # an older copy may be running
mkdir -p "$SUPPORT"
rm -rf "$SUPPORT/app"
mkdir -p "$SUPPORT/app"
cp -R "$SRC/shocker_chess" "$SUPPORT/app/"
find "$SUPPORT/app" -name '__pycache__' -type d -prune -exec rm -rf {} + 2>/dev/null || true

# ---- the .app bundle
if [ -w /Applications ] && [ -z "${SHOCKER_MAC_TEST:-}" ]; then APPS="/Applications"; else APPS="$HOME/Applications"; fi
APP="$APPS/$APP_NAME"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
[ -f "$SRC/packaging/mac/AppIcon.icns" ] && cp "$SRC/packaging/mac/AppIcon.icns" "$APP/Contents/Resources/AppIcon.icns"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Shocker Chess</string>
  <key>CFBundleDisplayName</key><string>Shocker Chess</string>
  <key>CFBundleIdentifier</key><string>local.shocker-chess</string>
  <key>CFBundleExecutable</key><string>shocker-chess</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>10.13</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.board-games</string>
</dict>
</plist>
PLIST

cat > "$APP/Contents/MacOS/shocker-chess" <<LAUNCH
#!/bin/bash
# Starts the Shocker Chess server in the background (or reuses the one already running) and opens it in your browser.
SUPPORT="\$HOME/Library/Application Support/Shocker Chess"
PY="$PY"
[ -x "\$PY" ] || PY="\$(command -v python3)"
export PYTHONPATH="\$SUPPORT/app"
nohup "\$PY" -m shocker_chess "\$@" >"\$SUPPORT/shocker-chess.log" 2>&1 &
sleep 1
LAUNCH
chmod +x "$APP/Contents/MacOS/shocker-chess"
touch "$APP"

note ""
note "Installed: $APP"
note "Open it from Launchpad or your Applications folder; it opens in your web browser."
note "To keep it handy, drag it from Applications onto the Dock."
note "Games and progress are saved in ~/.shocker-chess"
if command -v open >/dev/null 2>&1 && [ -z "${SHOCKER_MAC_TEST:-}" ]; then open "$APP"; fi
