#!/bin/zsh -il
# Double-click to build the iPhone app and install it on the iPhone plugged into this Mac.
cd "$(dirname "$0")" && node scripts/iphone.mjs
echo
read -k 1 "?Press any key to close."
