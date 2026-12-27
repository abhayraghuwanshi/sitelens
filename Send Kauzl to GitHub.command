#!/bin/zsh -il
# Double-click to save the phone app to GitHub, on the branch this folder is on.
# Apple's cloud build takes it from there.
cd "$(dirname "$0")"
branch=$(git branch --show-current)
git add -- README.md package.json package-lock.json vite.config.js server/index.mjs server/phone.mjs server/phone-door.mjs \
  scripts/phone.mjs scripts/iphone.mjs test/phone.test.js test/phone-door.test.js test/iphone.test.js \
  web/phone.html web/phone-app web/public/phone-icon.png web/public/phone.webmanifest mobile \
  "Kauzl on my phone.command" "Put Kauzl on my iPhone.command" "Send Kauzl to GitHub.command"
echo "Sending these to GitHub, branch $branch:"
git diff --cached --stat | cat
git diff --cached --quiet || git commit -q -m "Phone app, and the iPhone app project"
if git push origin "HEAD:$branch"; then echo "\nDone. The code is on GitHub."; else echo "\nGitHub didn't take it. Copy the message above to Claude."; fi
read -k 1 "?Press any key to close."
