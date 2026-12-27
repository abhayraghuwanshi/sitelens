#!/bin/zsh -il
# Double-click to start Kauzl and show the code your phone scans.
cd "${0:A:h}" && npm run phone
echo "\nKauzl stopped. If it says the address is already in use, quit the Kauzl app or the other window running it, then try again."
read -k 1 "?Press any key to close."
