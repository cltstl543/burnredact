#!/usr/bin/env sh
set -eu

INSTALL_DIR="${BURNREDACT_HOME:-$HOME/.burnredact}"
if [ -d "$INSTALL_DIR/.git" ]; then
  git -C "$INSTALL_DIR" pull --ff-only --quiet
else
  rm -rf "$INSTALL_DIR"
  git clone --depth 1 --quiet https://github.com/cltstl543/burnredact.git "$INSTALL_DIR"
fi
echo "BurnRedact installed to $INSTALL_DIR"
echo "Try: node \"$INSTALL_DIR/bin/burnredact.js\" inspect your-file.pdf"
