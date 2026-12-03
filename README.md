# Jammed: a daily gridlock puzzle for Reddit

Jammed is a Devvit Web game. Every day at 00:00 UTC a new 6x6 traffic-jam puzzle is posted. Drag cars to free the red one. Fewest moves wins, time breaks ties.

## Why it is Reddit-native
- Each daily post is its own puzzle (archive posts stay playable).
- Per-post leaderboard with u/ names, stored in Redis. Server replays every submitted solution, so scores cannot be faked.
- Daily streaks per user.
- "Share in comments" posts a spoiler-free result card as a comment from the player.
- A fresh puzzle every day by cron, difficulty ramps Monday (easy) to Sunday (gridlock).
- Optimal-solution BFS solver powers par and the hint button. Hints are disclosed in shares.

## Run
```
npm install
npm run build
devvit login
devvit upload      # private, not published
devvit playtest r/<your_test_sub>
```
Stack: TypeScript, Vite (client), esbuild (server CJS bundle), Express, `@devvit/web`.
