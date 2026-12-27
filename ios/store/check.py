"""Checks the listing text against App Store Connect's length limits: python3 ios/store/check.py"""
import pathlib, re, sys
text = (pathlib.Path(__file__).parent / 'listing.md').read_text()
bad = 0
for name, limit, body in re.findall(r'^## (.+?) \((\d+)\)\n(.*?)(?=^## )', text, re.S | re.M):
    n = len(body.strip()); over = n > int(limit); bad |= over
    print(f'{name}: {n}/{limit}' + (' TOO LONG' if over else ''))
sys.exit(bad)
