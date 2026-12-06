import express from 'express';
import { createServer, context, getServerPort, redis, reddit } from '@devvit/web/server';
import { generate, solve, validMove, withMove, isSolved, DIFFICULTY, type Car, type Move } from '../shared/game';

const app = express();
app.use(express.json({ limit: '50kb' }));
const router = express.Router();

const EPOCH = Date.UTC(2026, 11, 1); // Jammed #1 = Dec 1 2026
const todayUtc = () => new Date().toISOString().slice(0, 10);
const puzzleNo = (day: string) => Math.floor((Date.parse(day + 'T00:00:00Z') - EPOCH) / 86400000) + 1;
const dowName = (day: string) => DIFFICULTY[new Date(day + 'T00:00:00Z').getUTCDay()]!.name;

async function getPuzzle(day: string): Promise<{ cars: Car[]; par: number }> {
  const key = `puzzle:${day}`;
  const cached = await redis.get(key);
  if (cached) return JSON.parse(cached);
  const p = generate(day);
  await redis.set(key, JSON.stringify(p));
  return p;
}

async function dayForPost(): Promise<string> {
  const pid = context.postId;
  if (pid) {
    const d = await redis.get(`post:${pid}`);
    if (d) return d;
  }
  return todayUtc();
}

const score = (moves: number, secs: number) => moves * 100000 + Math.min(secs, 99999);

async function streakFor(user: string) {
  const h = await redis.hGetAll(`streak:${user}`);
  const today = todayUtc();
  const yest = new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
  let count = Number(h.count ?? 0);
  const last = h.last ?? '';
  if (last !== today && last !== yest) count = 0;
  return { count, best: Number(h.best ?? 0), last };
}

async function board(day: string, user: string | undefined) {
  const key = `lb:${day}`;
  const top = await redis.zRange(key, 0, 9, { by: 'rank' });
  const total = await redis.zCard(key);
  let you: { rank: number; moves: number; secs: number } | null = null;
  if (user) {
    const s = await redis.zScore(key, user);
    const r = await redis.zRank(key, user);
    if (s !== undefined && r !== undefined) you = { rank: r + 1, moves: Math.floor(s / 100000), secs: s % 100000 };
  }
  const stats = await redis.hGetAll(`stats:${day}`);
  return {
    top: top.map((t, i) => ({ rank: i + 1, user: t.member, moves: Math.floor(t.score / 100000), secs: t.score % 100000 })),
    total,
    you,
    perfect: Number(stats.perfect ?? 0),
    starts: Number(stats.starts ?? 0),
  };
}

router.get('/api/init', async (_req, res) => {
  try {
    const day = await dayForPost();
    const p = await getPuzzle(day);
    const user = (await reddit.getCurrentUsername()) ?? undefined;
    const bd = await board(day, user);
    const streak = user ? await streakFor(user) : { count: 0, best: 0, last: '' };
    if (user && !(await redis.hGet(`seen:${day}`, user))) {
      await redis.hSet(`seen:${day}`, { [user]: '1' });
      await redis.hIncrBy(`stats:${day}`, 'starts', 1);
    }
    res.json({
      day, no: puzzleNo(day), name: dowName(day), cars: p.cars, par: p.par, user: user ?? null,
      streak, board: bd, today: todayUtc(), isToday: day === todayUtc(),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e) });
  }
});

router.get('/api/board', async (_req, res) => {
  const day = await dayForPost();
  const user = (await reddit.getCurrentUsername()) ?? undefined;
  res.json(await board(day, user));
});

router.post('/api/submit', async (req, res) => {
  try {
    const day = await dayForPost();
    const user = await reddit.getCurrentUsername();
    if (!user) return res.status(401).json({ error: 'Log in to record a score.' });
    const p = await getPuzzle(day);
    const moves = (req.body?.moves ?? []) as Move[];
    const secs = Math.max(1, Math.min(99999, Math.round(Number(req.body?.secs) || 1)));
    const hints = Math.max(0, Math.min(99, Math.round(Number(req.body?.hints) || 0)));
    if (!Array.isArray(moves) || moves.length === 0 || moves.length > 500) return res.status(400).json({ error: 'bad moves' });
    let cars = p.cars;
    for (const m of moves) {
      if (!validMove(cars, m)) return res.status(400).json({ error: 'illegal move' });
      cars = withMove(cars, m);
    }
    if (!isSolved(cars)) return res.status(400).json({ error: 'not solved' });
    if (moves.length < p.par) return res.status(400).json({ error: 'impossible score' });

    const key = `lb:${day}`;
    const prev = await redis.zScore(key, user);
    const s = score(moves.length, secs);
    let improved = false;
    if (prev === undefined || s < prev) {
      await redis.zAdd(key, { member: user, score: s });
      improved = true;
      if (prev === undefined) {
        await redis.hIncrBy(`stats:${day}`, 'solved', 1);
        if (moves.length === p.par) await redis.hIncrBy(`stats:${day}`, 'perfect', 1);
      } else if (Math.floor(prev / 100000) !== p.par && moves.length === p.par) {
        await redis.hIncrBy(`stats:${day}`, 'perfect', 1);
      }
    }
    let streak = await streakFor(user);
    if (day === todayUtc() && streak.last !== day) {
      const count = streak.count + 1;
      const best = Math.max(streak.best, count);
      await redis.hSet(`streak:${user}`, { last: day, count: String(count), best: String(best) });
      streak = { count, best, last: day };
    }
    const bd = await board(day, user);
    res.json({ ok: true, improved, par: p.par, hints, streak, board: bd });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e) });
  }
});

router.post('/api/share', async (req, res) => {
  try {
    const day = await dayForPost();
    const text = String(req.body?.text ?? '').slice(0, 1500);
    if (!text || !context.postId) return res.status(400).json({ error: 'nothing to share' });
    const stickyId = await ensureScoresThread(context.postId as `t3_${string}`);
    try {
      await reddit.submitComment({ id: stickyId, text, runAs: 'USER' });
    } catch (e) {
      console.error('user comment failed, falling back to app', e);
      const u = await reddit.getCurrentUsername();
      await reddit.submitComment({ id: stickyId, text: `u/${u} shared:\n\n${text}`, runAs: 'APP' });
    }
    await redis.hIncrBy(`stats:${day}`, 'shares', 1);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e) });
  }
});

async function createDailyPost(day: string) {
  const exists = await redis.get(`daypost:${day}`);
  if (exists) return exists;
  const p = await getPuzzle(day);
  const post = await reddit.submitCustomPost({
    title: `Jammed #${puzzleNo(day)}: ${dowName(day)} (par ${p.par}). Free the red car.`,
    textFallback: { text: 'Jammed is a daily sliding-car puzzle. Open this post in the Reddit app or on new Reddit to play.' },
  });
  await redis.set(`post:${post.id}`, day);
  await redis.set(`daypost:${day}`, post.id);
  await ensureScoresThread(post.id);
  return post.id;
}

async function ensureScoresThread(postId: `t3_${string}`): Promise<`t1_${string}`> {
  const key = `postcomment:${postId}`;
  const existing = await redis.get(key);
  if (existing) return existing as `t1_${string}`;
  const sticky = await reddit.submitComment({
    id: postId,
    text: 'Scores thread. Solved today\'s jam? Tap "Share in comments" on the result card and your score is posted here as a reply from your own account.',
    runAs: 'APP',
  });
  await sticky.distinguish(true);
  await redis.set(key, sticky.id);
  return sticky.id as `t1_${string}`;
}

router.post('/internal/cron/daily-post', async (_req, res) => {
  try { await createDailyPost(todayUtc()); res.json({ status: 'ok' }); }
  catch (e) { console.error(e); res.status(500).json({ status: 'error' }); }
});

router.post('/internal/menu/create-post', async (_req, res) => {
  try {
    const id = await createDailyPost(todayUtc());
    const sub = context.subredditName;
    res.json({ navigateTo: `https://reddit.com/r/${sub}/comments/${String(id).replace('t3_', '')}` });
  } catch (e) { console.error(e); res.status(500).json({ showToast: 'Could not create the post' }); }
});

router.post('/internal/triggers/on-app-install', async (_req, res) => {
  try { await createDailyPost(todayUtc()); res.json({ status: 'ok' }); }
  catch (e) { console.error(e); res.status(500).json({ status: 'error' }); }
});

app.use(router);
const server = createServer(app);
server.on('error', (err) => console.error(`server error; ${err.stack}`));
server.listen(getServerPort());
void solve;
