#!/usr/bin/env sh
# Shocker Chess installer for Linux and macOS (on a Mac it runs install-mac.sh).
# Installs into ~/.local/share/shocker-chess and adds a `shocker-chess` command to ~/.local/bin.
# Needs only Python 3.8+ (no pip, no internet). Run with --uninstall to remove (your profile is kept).
set -eu

APP_DIR="${SHOCKER_INSTALL_DIR:-$HOME/.local/share/shocker-chess}"
BIN_DIR="${SHOCKER_BIN_DIR:-$HOME/.local/bin}"
SRC_DIR="$(cd "$(dirname "$0")" && pwd)"

# On a Mac, install a proper "Shocker Chess.app" instead.
if [ "$(uname -s)" = "Darwin" ] && [ -f "$SRC_DIR/install-mac.sh" ]; then
  exec bash "$SRC_DIR/install-mac.sh" "$@"
fi

if [ "${1:-}" = "--uninstall" ]; then
  rm -rf "$APP_DIR" "$BIN_DIR/shocker-chess"
  rm -f "$HOME/.local/share/applications/shocker-chess.desktop"
  rm -rf "$HOME/Applications/Shocker Chess.app"
  echo "Shocker Chess removed. Your games and habits are still in ~/.shocker-chess (delete it to forget everything)."
  exit 0
fi

PY=""
for c in python3 python; do
  if command -v "$c" >/dev/null 2>&1 && "$c" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)' 2>/dev/null; then
    PY="$(command -v "$c")"; break
  fi
done
if [ -z "$PY" ]; then
  echo "Shocker Chess needs Python 3.8 or newer. Install it from https://www.python.org/downloads/ and run this again." >&2
  exit 1
fi

echo "Installing Shocker Chess into $APP_DIR"
rm -rf "$APP_DIR"
mkdir -p "$APP_DIR" "$BIN_DIR"
cp -R "$SRC_DIR/shocker_chess" "$APP_DIR/"
find "$APP_DIR" -name '__pycache__' -type d -exec rm -rf {} + 2>/dev/null || true

cat > "$BIN_DIR/shocker-chess" <<LAUNCH
#!/usr/bin/env sh
PYTHONPATH="$APP_DIR\${PYTHONPATH:+:\$PYTHONPATH}" exec "$PY" -m shocker_chess "\$@"
LAUNCH
chmod +x "$BIN_DIR/shocker-chess"

case "$(uname -s)" in
  Linux)
    mkdir -p "$HOME/.local/share/applications"
    cat > "$HOME/.local/share/applications/shocker-chess.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=Shocker Chess
Comment=Chess bot that learns your habits and coaches your mistakes
Exec=$BIN_DIR/shocker-chess
Icon=applications-games
Terminal=false
Categories=Game;BoardGame;
DESK
    ;;
  Darwin)
    APP="$HOME/Applications/Shocker Chess.app/Contents/MacOS"
    mkdir -p "$APP"
    cat > "$APP/Shocker Chess" <<MAC
#!/bin/sh
exec "$BIN_DIR/shocker-chess"
MAC
    chmod +x "$APP/Shocker Chess"
    ;;
esac

echo ""
echo "Installed! Start it with:  shocker-chess"
case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) echo "(Note: $BIN_DIR is not on your PATH. Run $BIN_DIR/shocker-chess, or add it to PATH.)" ;;
esac
echo "Your games and habits are stored in ~/.shocker-chess"
