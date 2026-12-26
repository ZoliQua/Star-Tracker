#!/usr/bin/env node
// Builds the machine-readable feed for automations (e.g. a Claude routine):
//   api/feed.json   everything an agent needs in one file (schema: docs/feed-schema.md)
//   api/tasks.json  only the open pull requests and issues
//   api/rss.xml, api/rss.de.xml, api/rss.hu.xml  the change log as RSS 2.0
//
// Called by check.mjs after every check. Standalone it rebuilds the feed
// from the existing data/ files without any API call:  node scripts/feed.mjs

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LANGS, TEXT, eventText, eventUrl } from './text.mjs';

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
  if (e.notable) out.notable = e.notable;
  if (e.type === 'fork_progress') {
    Object.assign(out, { ahead_by: e.ahead_by, behind_by: e.behind_by, new_commits: e.new_commits, commits: e.commits ?? [] });
  }
  return out;
}

export function buildFeed(state, events, now = state.generatedAt, extra = {}) {
  const { users = {}, traffic = { repos: {} }, notableMin = 100 } = extra;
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

  // Stargazers with a large following, most followed first.
  const starredBy = {};
  for (const r of Object.values(state.repos)) {
    for (const [login, at] of Object.entries(r.stargazers)) (starredBy[login] ||= []).push({ repo: r.full_name, starred_at: at });
  }
  const notable = Object.entries(starredBy)
    .filter(([login]) => !isOwner(login) && (users[login]?.followers ?? 0) >= notableMin)
    .map(([login, repos]) => {
      const u = users[login];
      return { login, url: `https://github.com/${login}`, name: u.name ?? null, company: u.company ?? null, followers: u.followers,
        public_repos: u.public_repos, type: u.type, repos: repos.sort((a, b) => (b.starred_at || '').localeCompare(a.starred_at || '')) };
    })
    .sort((a, b) => b.followers - a.followers);

  // Traffic of the last 14 days (GitHub's window) per repo.
  const cutoff = new Date(new Date(now) - 14 * DAY).toISOString().slice(0, 10);
  const sum14 = (days = {}) => Object.entries(days).filter(([d]) => d > cutoff).reduce((m, [, [c, u]]) => [m[0] + c, m[1] + u], [0, 0]);
  const trafficRepos = Object.entries(traffic.repos).map(([name, t]) => {
    const [views, viewers] = sum14(t.views), [clones, cloners] = sum14(t.clones);
    return { repo: name, views_14d: views, unique_visitors_14d: viewers, clones_14d: clones, unique_cloners_14d: cloners, top_referrers: (t.referrers || []).slice(0, 5) };
  }).filter((t) => t.views_14d || t.clones_14d).sort((a, b) => b.views_14d - a.views_14d);

  const releases = Object.values(state.repos).filter((r) => r.releases?.length).map((r) => ({
    repo: r.full_name, total_downloads: r.downloads || 0, releases: r.releases.length,
    latest: { tag: r.releases[0].tag, published_at: r.releases[0].published_at, url: r.releases[0].url, downloads: r.releases[0].downloads },
  })).sort((a, b) => b.total_downloads - a.total_downloads);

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
    traffic_14d: {
      views: trafficRepos.reduce((n, t) => n + t.views_14d, 0),
      clones: trafficRepos.reduce((n, t) => n + t.clones_14d, 0),
      repos: trafficRepos,
    },
    release_downloads: { total: releases.reduce((n, r) => n + r.total_downloads, 0), repos: releases },
    notable_stargazers: { min_followers: notableMin, users: notable },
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

const xml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

export function buildRss(events, now, lang = 'en') {
  const T = TEXT[lang];
  const file = lang === 'en' ? 'rss.xml' : `rss.${lang}.xml`;
  const items = events.filter((e) => !e.baseline).slice(0, 60).map((e) => {
    const title = eventText(e, lang);
    const commits = e.type === 'fork_progress' && e.commits?.length
      ? '<ul>' + e.commits.map((c) => `<li><code>${xml(c.sha)}</code> ${xml(c.message)}</li>`).join('') + '</ul>' : '';
    return `    <item>
      <title>${xml(title)}</title>
      <link>${xml(eventUrl(e))}</link>
      <guid isPermaLink="false">${xml(eventOut(e).id)}</guid>
      <pubDate>${new Date(e.detected || e.at).toUTCString()}</pubDate>
      <category>${xml(e.type)}</category>
      <description>${xml(`<p>${xml(title)}</p>${commits}<p><a href="https://github.com/${e.repo}">${e.repo}</a></p>`)}</description>
    </item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xml(T.rssTitle)}</title>
    <link>${SITE}</link>
    <atom:link href="${SITE}api/${file}" rel="self" type="application/rss+xml"/>
    <description>${xml(T.rssDesc)}</description>
    <language>${lang}</language>
    <lastBuildDate>${new Date(now).toUTCString()}</lastBuildDate>
    <ttl>720</ttl>
${items.join('\n')}
  </channel>
</rss>
`;
}

export async function writeFeed(state, events, now, extra) {
  const { feed, tasksFile } = buildFeed(state, events, now, extra);
  const dir = join(ROOT, 'api');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'feed.json'), JSON.stringify(feed, null, 2) + '\n');
  await writeFile(join(dir, 'tasks.json'), JSON.stringify(tasksFile, null, 2) + '\n');
  for (const lang of LANGS) await writeFile(join(dir, lang === 'en' ? 'rss.xml' : `rss.${lang}.xml`), buildRss(events, now, lang));
  return feed;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const state = JSON.parse(await readFile(join(ROOT, 'data', 'state.json'), 'utf8'));
  const events = JSON.parse(await readFile(join(ROOT, 'data', 'events.json'), 'utf8'));
  const opt = async (f, d) => JSON.parse(await readFile(join(ROOT, 'data', f), 'utf8').catch(() => JSON.stringify(d)));
  const config = JSON.parse(await readFile(join(ROOT, 'config.json'), 'utf8'));
  const feed = await writeFeed(state, events, state.generatedAt,
    { users: await opt('users.json', {}), traffic: await opt('traffic.json', { repos: {} }), notableMin: config.notableFollowers ?? 100 });
  console.log(`api/feed.json: ${feed.open_tasks.length} open tasks, ${feed.attention.length} need attention, ${feed.last_7_days.length} events in 7 days.`);
}
