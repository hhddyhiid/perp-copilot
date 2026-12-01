#!/usr/bin/env bash
# Installs the Surfpool binary used by `npm run e2e:local`.
#
# Why not solana-test-validator: Agave 4.x's accounts-db requires io_uring, which
# many containers/sandboxes do not provide (it panics on startup). Surfpool is
# the local SVM the Solana docs point to, ships a faucet, and runs anywhere.
set -euo pipefail

DIR="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${SURFPOOL_VERSION:-v1.8.0}"
TARGET="$DIR/tools/surfpool"

if [ -x "$TARGET/surfpool" ]; then
  echo "surfpool already installed: $($TARGET/surfpool --version)"
  exit 0
fi

mkdir -p "$TARGET"
URL="https://github.com/solana-foundation/surfpool/releases/download/${VERSION}/surfpool-linux-x64.tar.gz"
echo "downloading $URL"
curl -sSL "$URL" -o "$TARGET/surfpool.tar.gz"
tar -xzf "$TARGET/surfpool.tar.gz" -C "$TARGET"
chmod +x "$TARGET/surfpool"
"$TARGET/surfpool" --version
