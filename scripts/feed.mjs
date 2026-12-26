#!/usr/bin/env node
// Builds the machine-readable feed for automations (e.g. a Claude routine):
//   api/feed.json   everything an agent needs in one file (schema: docs/feed-schema.md)
//   api/tasks.json  only the open pull requests and issues
//
// Called by check.mjs after every check. Standalone it rebuilds the feed
// from the existing data/ files without any API call:  node scripts/feed.mjs

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SCHEMA = 'star-tracker.feed/v1';
const SITE = 'https://zoliqua.github.io/Star-Tracker/';
const DAY = 864e5;

const days = (from, to) => Math.max(0, Math.floor((new Date(to) - new Date(from)) / DAY));

// Next scheduled run: 05:00 and 17:00 UTC (see .github/workflows/check.yml).
function nextCheck(now) {
  const d = new Date(now);
  for (const h of [5, 17, 29]) {
    const c = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h));
    if (c > d) return c.toISOString();
  }
}

function eventOut(e) {
  const key = e.number ?? e.actor ?? e.title ?? '';
  const out = {
    id: `${e.type}:${e.repo}:${key}:${e.at}`,
    type: e.type,
    repo: e.repo,
    at: e.at,
    detected_at: e.detected,
    actor: e.actor ?? null,
    title: e.title ?? null,
    number: e.number ?? null,
    url: e.url ?? null,
  };
  if (e.type === 'fork_progress') {
    Object.assign(out, { ahead_by: e.ahead_by, behind_by: e.behind_by, new_commits: e.new_commits, commits: e.commits ?? [] });
  }
  return out;
}

export function buildFeed(state, events, now = state.generatedAt) {
  const owner = (state.owner || '').toLowerCase();
  const isOwner = (login) => (login || '').toLowerCase() === owner;
  const fresh = events.filter((e) => !e.baseline);
  const since7 = new Date(now) - 7 * DAY;

  const tasks = [];
  for (const r of Object.values(state.repos)) {
    for (const [n, p] of Object.entries(r.prs)) {
      tasks.push({
        id: `pr:${r.full_name}#${n}`, kind: 'pull_request', repo: r.full_name, number: +n, title: p.title, url: p.url,
        author: p.user, author_is_owner: isOwner(p.user), draft: !!p.draft, head: p.head ?? null,
        labels: p.labels ?? [], created_at: p.created_at, updated_at: p.updated_at ?? null, age_days: days(p.created_at, now),
      });
    }
    for (const [n, i] of Object.entries(r.issues)) {
      tasks.push({
        id: `issue:${r.full_name}#${n}`, kind: 'issue', repo: r.full_name, number: +n, title: i.title, url: i.url,
        author: i.user, author_is_owner: isOwner(i.user), comments: i.comments ?? 0,
        labels: i.labels ?? [], created_at: i.created_at, updated_at: i.updated_at ?? null, age_days: days(i.created_at, now),
      });
    }
  }
  tasks.sort((a, b) => b.created_at.localeCompare(a.created_at));

  const activeForks = [];
  for (const r of Object.values(state.repos)) {
    for (const [name, f] of Object.entries(r.forks)) {
      if (!(f.ahead_by > 0)) continue;
      activeForks.push({
        fork: name, url: f.url, owner: f.owner, source: r.full_name, branch: f.branch,
        ahead_by: f.ahead_by, behind_by: f.behind_by, pushed_at: f.pushed_at,
        compare_url: `${r.url}/compare/${r.default_branch || 'HEAD'}...${f.owner}:${name.split('/')[1]}:${f.branch}`,
        commits: f.commits,
      });
    }
  }
  activeForks.sort((a, b) => b.pushed_at.localeCompare(a.pushed_at));

  // What probably needs a human (or an agent) to act.
  const attention = [
    ...tasks.filter((t) => t.kind === 'pull_request' && !t.author_is_owner && !t.draft)
      .map((t) => ({ reason: 'external_pull_request', task: t.id, repo: t.repo, url: t.url, title: t.title, since: t.created_at })),
    ...tasks.filter((t) => t.kind === 'issue' && !t.author_is_owner && t.comments === 0)
      .map((t) => ({ reason: 'unanswered_issue', task: t.id, repo: t.repo, url: t.url, title: t.title, since: t.created_at })),
    ...activeForks.filter((f) => new Date(f.pushed_at) >= since7)
      .map((f) => ({ reason: 'fork_with_recent_commits', fork: f.fork, repo: f.source, url: f.compare_url, title: `${f.ahead_by} commits ahead`, since: f.pushed_at })),
  ];

  const feed = {
    schema: SCHEMA,
    generated_at: now,
    next_check_at: nextCheck(now),
    owner: state.owner,
    dashboard: SITE,
    docs: 'https://github.com/ZoliQua/Star-Tracker/blob/main/docs/feed-schema.md',
    status: {
      ok: !(state.failures?.length || state.starFailures?.length),
      failed_repos: state.failures ?? [],
      stargazers_unavailable: state.starFailures ?? [],
    },
    totals: {
      repos: state.totals.repos, stars: state.totals.stars, forks: state.totals.forks,
      active_forks: state.totals.activeForks, open_issues: state.totals.issues, open_pull_requests: state.totals.prs,
    },
    new_since_last_check: fresh.filter((e) => e.detected === now).map(eventOut),
    last_7_days: fresh.filter((e) => new Date(e.detected) >= since7).map(eventOut),
    attention,
    open_tasks: tasks,
    active_forks: activeForks,
  };
  const tasksFile = {
    schema: SCHEMA, generated_at: now, owner: state.owner,
    counts: { pull_requests: tasks.filter((t) => t.kind === 'pull_request').length, issues: tasks.filter((t) => t.kind === 'issue').length },
    open_tasks: tasks,
  };
  return { feed, tasksFile };
}

export async function writeFeed(state, events, now) {
  const { feed, tasksFile } = buildFeed(state, events, now);
  const dir = join(ROOT, 'api');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'feed.json'), JSON.stringify(feed, null, 2) + '\n');
  await writeFile(join(dir, 'tasks.json'), JSON.stringify(tasksFile, null, 2) + '\n');
  return feed;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const state = JSON.parse(await readFile(join(ROOT, 'data', 'state.json'), 'utf8'));
  const events = JSON.parse(await readFile(join(ROOT, 'data', 'events.json'), 'utf8'));
  const feed = await writeFeed(state, events, state.generatedAt);
  console.log(`api/feed.json: ${feed.open_tasks.length} open tasks, ${feed.attention.length} need attention, ${feed.last_7_days.length} events in 7 days.`);
}
