# Live play and the playtest protocol

`live.js` lets a reviewer play the real game one action at a time and see only what is on the screen now, the way a person
does. Every tap lands a human reaction time (0.45 s by default) after the last picture the player saw, so a popup that
arrives in that gap takes the tap, just as it would on a phone. Each action returns one strip: what you saw, where the
finger actually landed (red ring), +0.3 s, +1 s. `--film` adds every frame of the next second, for slow-motion review.

```sh
node tools/live/live.js start --dir /tmp/me --start fresh          # or returning, veteran:30
node tools/live/live.js do --dir /tmp/me "tap 195 600" --say "I think this opens the shop"
node tools/live/live.js do --dir /tmp/me "wait 10s"
node tools/live/live.js do --dir /tmp/me "away 2h"                 # leave the app, come back later
node tools/live/live.js do --dir /tmp/me "reopen"                  # close the app fully and open it again
node tools/live/live.js stop --dir /tmp/me
```

`/tmp/me/session.md` is the session log: each action with the player's own words beside it, the picture, and (for the
analyst, not the player) what was under the finger.

## How a review round runs (2026-12-25)

Built from how game user researchers and QA testers work (Valve's playtest talk, Microsoft's RITE method, Schell Games'
playtest questions, Kolibri's multi-session idle test, Nielsen's small-iterative-tests finding, session-based exploratory
testing, Hodent's usability pillars). The rules that matter:

1. **Fresh eyes every round.** A tester who has seen the game is spent. Every round uses new agents that have read nothing
   about the game, its code or earlier findings.
2. **Watch what they do, not just what they say.** Players say "fine" after struggling. The analyst reads the session logs
   (pauses, repeated taps, taps that landed on something else, expectations that didn't match) before reading opinions.
3. **Think aloud, before and after.** Before an action the player says what they see and expect; after, whether it
   matched. A mismatch is the finding.
4. **Several small rounds beat one big one** (RITE): fix what is clear after a round, then test again with new players.
5. **Play the way the game is really played.** An idle game is played in short sessions with long gaps, so one tester
   plays three sessions with `away` gaps and a `reopen`.
6. **Neutral questions after the session** (frustrating moment, favourite moment, wanted to do but couldn't, magic wand,
   what were you doing, how would you describe it to a friend). Never ask leading yes/no questions.
7. **Different lenses, one round:** a blind critic (brief: the game and "give critical feedback", nothing else), first-time
   players thinking aloud, a multi-session idle player, a later-game player, an exploratory QA tester with charters
   (interruptions, fast taps, every control), and a usability expert walking the heuristics.
8. **Rank by what a player feels:** severity (blocks / annoys / polish) times how many testers hit it. One tester's taste
   is a note; three testers tripping on the same moment is a fix.
