#!/usr/bin/env node
// Star-Tracker: snapshot every repo of the owner, diff against the previous
// snapshot and append change events. No dependencies, Node 20+.
//
//   GITHUB_TOKEN=... node scripts/check.mjs
//
// Writes data/state.json (latest snapshot), data/events.json (change log,
// newest first), data/history.json (totals over time), data/traffic.json
// (daily views and clones, kept beyond GitHub's 14 days) and data/users.json
// (public profiles of stargazers, for the notable list).

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFeed } from './feed.mjs';
import { TEXT, eventText, eventUrl } from './text.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'data');
const API = 'https://api.github.com';
const TOKEN = process.env.GH_PAT?.trim() || process.env.GITHUB_TOKEN || process.env.GH_TOKEN;

if (process.env.GITHUB_ACTIONS && !process.env.GH_PAT?.trim()) {
  console.error('GH_PAT secret is missing or empty. GITHUB_TOKEN cannot read other repos\' stargazers.\n' +
    'Set it at Settings → Secrets and variables → Actions → GH_PAT (a fine-grained token with public read-only access).');
  process.exit(1);
}
if (!TOKEN) {
  console.error('Missing token: set GITHUB_TOKEN (or GH_PAT).');
  process.exit(1);
}

const config = JSON.parse(await readFile(join(ROOT, 'config.json'), 'utf8'));
let requests = 0;

async function gh(path, { accept = 'application/vnd.github+json', allow404 = false } = {}) {
  const url = path.startsWith('http') ? path : API + path;
  for (let attempt = 0; ; attempt++) {
    requests++;
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        Accept: accept,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'star-tracker',
      },
    });
    if (res.ok) return { data: await res.json(), headers: res.headers };
    if (allow404 && (res.status === 404 || res.status === 422)) return null;
    const retryable = res.status >= 500 || res.status === 429 ||
      (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0');
    if (retryable && attempt < 3) {
      const reset = Number(res.headers.get('x-ratelimit-reset') || 0) * 1000;
      const wait = reset ? Math.min(Math.max(reset - Date.now(), 1000), 60_000) : 2000 * (attempt + 1);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    throw new Error(`GitHub ${res.status} for ${path}: ${(await res.text()).slice(0, 200)}`);
  }
}

async function paginate(path, opts) {
  const out = [];
  let url = API + path + (path.includes('?') ? '&' : '?') + 'per_page=100';
  while (url) {
    const page = await gh(url, opts);
    if (!page) break;
    out.push(...page.data);
    const next = (page.headers.get('link') || '').match(/<([^>]+)>;\s*rel="next"/);
    url = next ? next[1] : null;
  }
  return out;
}

async function readJson(name, fallback) {
  try { return JSON.parse(await readFile(join(DATA, name), 'utf8')); }
  catch { return fallback; }
}

// ---------- collect ----------

async function graphqlStargazers(fullName) {
  const [owner, name] = fullName.split('/');
  const out = [];
  let after = null;
  for (;;) {
    requests++;
    const res = await fetch(API + '/graphql', {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'star-tracker' },
      body: JSON.stringify({
        query: `query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){
          stargazers(first:100,after:$after){pageInfo{hasNextPage endCursor} edges{starredAt node{login}}}}}`,
        variables: { owner, name, after },
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.errors) {
      throw new Error(`GraphQL ${res.status}: ${JSON.stringify(body.errors || body).slice(0, 160)}`);
    }
    const page = body.data.repository.stargazers;
    out.push(...page.edges.map((e) => ({ user: { login: e.node.login }, starred_at: e.starredAt })));
    if (!page.pageInfo.hasNextPage) return out;
    after = page.pageInfo.endCursor;
  }
}

async function listRepos() {
  // GITHUB_TOKEN in Actions cannot read /user (403); then only public repos are listed.
  const me = await gh('/user').then((r) => r.data.login, () => null);
  const owner = config.owner || me;
  // /user/repos sees private repos, but only with a personal token of the owner.
  const repos = me && me.toLowerCase() === owner.toLowerCase()
    ? await paginate('/user/repos?affiliation=owner&sort=full_name')
    : await paginate(`/users/${owner}/repos?type=owner&sort=full_name`);
  return repos.filter((r) =>
    (config.includePrivate || !r.private) &&
    (config.includeForks || !r.fork) &&
    (config.includeArchived || !r.archived) &&
    !config.exclude.includes(r.name));
}

async function forkProgress(repo, fork, prev) {
  const info = {
    owner: fork.owner.login,
    url: fork.html_url,
    created_at: fork.created_at,
    pushed_at: fork.pushed_at,
    branch: fork.default_branch,
    stars: fork.stargazers_count,
    ahead_by: 0,
    behind_by: 0,
    head: null,
    commits: [],
  };
  // A fork that was never pushed to cannot be ahead; reuse the old result
  // when nothing was pushed since the last check.
  const neverPushed = new Date(fork.pushed_at) <= new Date(fork.created_at);
  if (neverPushed) return info;
  if (prev && prev.pushed_at === fork.pushed_at && prev.head !== undefined) {
    return { ...prev, stars: fork.stargazers_count };
  }
  const head = `${fork.owner.login}:${fork.name}:${fork.default_branch}`;
  const cmp = await gh(
    `/repos/${repo.full_name}/compare/${encodeURIComponent(repo.default_branch)}...${encodeURIComponent(head)}`,
    { allow404: true });
  if (!cmp) { info.error = 'compare failed'; return info; }
  const c = cmp.data;
  info.ahead_by = c.ahead_by;
  info.behind_by = c.behind_by;
  info.head = c.commits.at(-1)?.sha ?? null;
  info.commits = c.commits.slice(-8).reverse().map((x) => ({
    sha: x.sha.slice(0, 7),
    message: x.commit.message.split('\n')[0].slice(0, 140),
    author: x.author?.login || x.commit.author?.name,
    date: x.commit.author?.date,
    url: x.html_url,
  }));
  return info;
}

async function releases(repo) {
  const list = await paginate(`/repos/${repo.full_name}/releases`, { allow404: true });
  const out = list.filter((r) => !r.draft).map((r) => ({
    tag: r.tag_name,
    name: r.name || r.tag_name,
    published_at: r.published_at,
    url: r.html_url,
    prerelease: r.prerelease,
    downloads: r.assets.reduce((n, a) => n + a.download_count, 0),
    assets: r.assets.map((a) => ({ name: a.name, downloads: a.download_count })),
  }));
  out.sort((a, b) => (b.published_at || '').localeCompare(a.published_at || ''));
  return out;
}

// Traffic needs push access (the owner's token). GitHub keeps only 14 days, so
// every check merges the days it sees into data/traffic.json.
async function traffic(repo) {
  const base = `/repos/${repo.full_name}/traffic`;
  const [views, clones, referrers, paths] = await Promise.all([
    gh(`${base}/views`), gh(`${base}/clones`), gh(`${base}/popular/referrers`), gh(`${base}/popular/paths`),
  ]);
  const days = (list) => Object.fromEntries(list.map((d) => [d.timestamp.slice(0, 10), [d.count, d.uniques]]));
  return {
    views: days(views.data.views),
    clones: days(clones.data.clones),
    referrers: referrers.data.map((r) => ({ referrer: r.referrer, count: r.count, uniques: r.uniques })),
    paths: paths.data.slice(0, 10).map((p) => ({ path: p.path, title: p.title, count: p.count, uniques: p.uniques })),
  };
}

async function snapshotRepo(repo, prev) {
  let starError = null;
  const [stargazers, forks, issuesAndPrs, pulls] = await Promise.all([
    repo.stargazers_count
      ? paginate(`/repos/${repo.full_name}/stargazers`, { accept: 'application/vnd.github.star+json' })
        // some tokens reject the timestamped media type; the plain list still works
        // fine-grained tokens are refused by the REST stargazers endpoint; GraphQL works
        .catch(() => graphqlStargazers(repo.full_name))
        .catch((err) => { starError = err; return null; })
      : [],
    repo.forks_count ? paginate(`/repos/${repo.full_name}/forks?sort=newest`) : [],
    paginate(`/repos/${repo.full_name}/issues?state=open`),
    paginate(`/repos/${repo.full_name}/pulls?state=open`),
  ]);

  // GitHub only lists stargazers to the owner's token with repo write access; others
  // get 404 (REST) or an empty list (GraphQL). Never trust an empty list for a starred repo.
  if (stargazers && stargazers.length === 0 && repo.stargazers_count > 0) {
    starError = new Error(`empty stargazer list but stargazers_count=${repo.stargazers_count}`);
  }
  const starOk = stargazers && !starError;
  // Without the stargazer list keep the previous one, so nobody looks like they unstarred.
  const starMap = starOk
    ? Object.fromEntries(stargazers.map((s) => [s.user.login, s.starred_at]))
    : prev?.stargazers ?? {};

  const forkMap = {};
  for (const f of forks) {
    forkMap[f.full_name] = await forkProgress(repo, f, prev?.forks?.[f.full_name]);
  }

  const issues = {};
  for (const i of issuesAndPrs) {
    if (i.pull_request) continue;
    issues[i.number] = { title: i.title, user: i.user?.login, created_at: i.created_at, updated_at: i.updated_at, url: i.html_url, comments: i.comments, labels: (i.labels || []).map((l) => l.name) };
  }
  const prs = {};
  for (const p of pulls) {
    prs[p.number] = { title: p.title, user: p.user?.login, created_at: p.created_at, updated_at: p.updated_at, url: p.html_url, draft: p.draft, head: p.head?.label, labels: (p.labels || []).map((l) => l.name) };
  }

  return {
    name: repo.name,
    full_name: repo.full_name,
    url: repo.html_url,
    description: repo.description,
    language: repo.language,
    private: repo.private,
    fork: repo.fork,
    archived: repo.archived,
    pushed_at: repo.pushed_at,
    default_branch: repo.default_branch,
    created_at: repo.created_at,
    stars: starOk ? stargazers.length : repo.stargazers_count,
    stargazers: starMap,
    starError: starError ? String(starError.message).slice(0, 160) : undefined,
    forks: forkMap,
    issues,
    prs,
  };
}

// ---------- diff ----------

function diffRepo(prev, cur, now) {
  const events = [];
  const baseline = !prev;
  const ev = (type, at, data) => events.push({ type, repo: cur.full_name, at: at || now, detected: now, baseline, ...data });
  const p = prev || { stargazers: {}, forks: {}, issues: {}, prs: {} };

  for (const [login, at] of Object.entries(cur.stargazers)) {
    if (!(login in p.stargazers)) ev('star', at || now, { actor: login, url: `https://github.com/${login}` });
  }
  for (const login of Object.keys(p.stargazers)) {
    if (!(login in cur.stargazers)) ev('unstar', now, { actor: login, url: `https://github.com/${login}` });
  }

  for (const [name, f] of Object.entries(cur.forks)) {
    const old = p.forks[name];
    if (!old) ev('fork', f.created_at, { actor: f.owner, title: name, url: f.url });
    const grew = f.ahead_by > 0 && (!old || f.head !== old.head) && f.ahead_by >= (old?.ahead_by ?? 0);
    if (grew) {
      ev('fork_progress', baseline || !old ? f.pushed_at : now, {
        actor: f.owner, title: name, url: f.url,
        ahead_by: f.ahead_by, behind_by: f.behind_by,
        new_commits: f.ahead_by - (old?.ahead_by ?? 0),
        commits: f.commits.slice(0, 5),
      });
    }
  }
  for (const name of Object.keys(p.forks)) {
    if (!(name in cur.forks)) ev('fork_deleted', now, { actor: p.forks[name].owner, title: name });
  }

  for (const [n, i] of Object.entries(cur.issues)) {
    if (!(n in p.issues)) ev('issue_opened', i.created_at, { actor: i.user, number: +n, title: i.title, url: i.url });
  }
  for (const [n, i] of Object.entries(p.issues)) {
    if (!(n in cur.issues)) ev('issue_closed', now, { actor: i.user, number: +n, title: i.title, url: i.url });
  }
  for (const [n, pr] of Object.entries(cur.prs)) {
    if (!(n in p.prs)) ev('pr_opened', pr.created_at, { actor: pr.user, number: +n, title: pr.title, url: pr.url });
  }
  for (const [n, pr] of Object.entries(p.prs)) {
    if (!(n in cur.prs)) ev('pr_closed', now, { actor: pr.user, number: +n, title: pr.title, url: pr.url });
  }
  return events;
}

async function markMerged(events) {
  for (const e of events) {
    if (e.type !== 'pr_closed') continue;
    const r = await gh(`/repos/${e.repo}/pulls/${e.number}`, { allow404: true });
    if (r?.data?.merged_at) { e.type = 'pr_merged'; e.at = r.data.merged_at; }
  }
}

// ---------- main ----------

const now = new Date().toISOString();
const prevState = await readJson('state.json', { repos: {} });
const prevEvents = await readJson('events.json', []);
const history = await readJson('history.json', []);

const repos = await listRepos();
console.log(`Checking ${repos.length} repos…`);

const state = { generatedAt: now, owner: config.owner, repos: {} };
const trafficData = await readJson('traffic.json', { repos: {} });
const users = await readJson('users.json', {});
const trafficFailures = [];

function mergeTraffic(store, name, fresh) {
  const old = store.repos[name] || { views: {}, clones: {} };
  // A day inside GitHub's window may still grow (today), so the fresh value wins.
  store.repos[name] = {
    views: { ...old.views, ...fresh.views },
    clones: { ...old.clones, ...fresh.clones },
    referrers: fresh.referrers,
    paths: fresh.paths,
  };
}
const newEvents = [];
const failures = [];
const starFailures = [];

for (const repo of repos) {
  try {
    const prev = prevState.repos[repo.full_name];
    const cur = await snapshotRepo(repo, prev);
    cur.releases = await releases(repo).catch((err) => {
      console.warn(`  ! ${repo.full_name}: releases unavailable (${err.message})`);
      return prev?.releases ?? [];
    });
    cur.downloads = cur.releases.reduce((n, r) => n + r.downloads, 0);
    if (config.traffic !== false) {
      try {
        mergeTraffic(trafficData, repo.full_name, await traffic(repo));
      } catch (err) {
        trafficFailures.push(repo.full_name);
        console.warn(`  ! ${repo.full_name}: traffic unavailable (${err.message.slice(0, 80)})`);
      }
    }
    state.repos[repo.full_name] = cur;
    if (cur.starError) {
      starFailures.push(repo.full_name);
      console.warn(`  ! ${repo.full_name}: stargazers unavailable (${cur.starError})`);
    }
    newEvents.push(...diffRepo(prev, cur, now));
  } catch (err) {
    failures.push(repo.full_name);
    console.warn(`  ! ${repo.full_name}: ${err.message}`);
    // keep the old snapshot so a transient failure does not look like deletions
    if (prevState.repos[repo.full_name]) state.repos[repo.full_name] = prevState.repos[repo.full_name];
  }
}

// Repos that disappeared (deleted / made private / renamed).
for (const name of Object.keys(prevState.repos)) {
  if (!state.repos[name] && !failures.includes(name)) {
    newEvents.push({ type: 'repo_removed', repo: name, at: now, detected: now, baseline: false });
  }
}

await markMerged(newEvents);

// Public profiles of stargazers, refreshed monthly, for the notable list.
const PROFILE_TTL = 30 * 864e5;
const logins = new Set(Object.values(state.repos).flatMap((r) => Object.keys(r.stargazers)));
let fetchedProfiles = 0;
for (const login of logins) {
  const u = users[login];
  if (u && Date.now() - new Date(u.fetched_at) < PROFILE_TTL) continue;
  if (fetchedProfiles >= (config.maxProfileFetches ?? 400)) break;
  fetchedProfiles++;
  const r = await gh(`/users/${encodeURIComponent(login)}`, { allow404: true }).catch(() => null);
  if (!r) continue;
  const d = r.data;
  users[login] = {
    name: d.name, company: d.company, bio: d.bio ? d.bio.slice(0, 160) : null, blog: d.blog || null,
    type: d.type, followers: d.followers, public_repos: d.public_repos, created_at: d.created_at, fetched_at: now,
  };
}
for (const login of Object.keys(users)) if (!logins.has(login)) delete users[login];
const notableMin = config.notableFollowers ?? 100;
for (const e of newEvents) {
  if (e.type === 'star' && (users[e.actor]?.followers ?? 0) >= notableMin) e.notable = users[e.actor].followers;
}
newEvents.sort((a, b) => b.at.localeCompare(a.at));

const totals = { repos: 0, stars: 0, forks: 0, issues: 0, prs: 0, activeForks: 0 };
const perRepo = {};
for (const r of Object.values(state.repos)) {
  const forks = Object.values(r.forks);
  totals.repos++;
  totals.stars += r.stars;
  totals.forks += forks.length;
  totals.issues += Object.keys(r.issues).length;
  totals.prs += Object.keys(r.prs).length;
  totals.activeForks += forks.filter((f) => f.ahead_by > 0).length;
  perRepo[r.name] = [r.stars, forks.length, r.downloads || 0];
}
state.totals = totals;
state.failures = failures;
state.starFailures = starFailures;
state.requests = requests;
state.trafficFailures = trafficFailures;
state.downloads = Object.values(state.repos).reduce((n, r) => n + (r.downloads || 0), 0);
trafficData.updatedAt = now;
history.push({ at: now, ...totals, perRepo });

const events = [...newEvents, ...prevEvents].slice(0, config.maxEvents);

await mkdir(DATA, { recursive: true });
await writeFile(join(DATA, 'state.json'), JSON.stringify(state));
await writeFile(join(DATA, 'events.json'), JSON.stringify(events));
await writeFile(join(DATA, 'history.json'), JSON.stringify(history.slice(-config.maxHistory)));
if (config.traffic !== false) await writeFile(join(DATA, 'traffic.json'), JSON.stringify(trafficData));
await writeFile(join(DATA, 'users.json'), JSON.stringify(users));
await writeFeed(state, events, now, { users, traffic: trafficData, notableMin });

const fresh = newEvents.filter((e) => !e.baseline);
const counts = fresh.reduce((m, e) => ((m[e.type] = (m[e.type] || 0) + 1), m), {});
console.log(`Done: ${totals.repos} repos, ${totals.stars} stars, ${totals.forks} forks, ${requests} API calls.`);
console.log(`New events: ${fresh.length}`, counts, newEvents.length - fresh.length ? `(+${newEvents.length - fresh.length} baseline)` : '');

// Digest for the notification step of the workflow (posted as an issue comment).
if (process.env.NOTIFY_FILE && fresh.length) {
  const lang = config.notifyLang || 'hu';
  const T = TEXT[lang] || TEXT.en;
  const order = ['pr_opened', 'issue_opened', 'fork_progress', 'star', 'fork', 'pr_merged', 'pr_closed', 'issue_closed', 'unstar', 'fork_deleted', 'repo_removed'];
  const sorted = fresh.slice().sort((a, b) => (b.notable ? 1 : 0) - (a.notable ? 1 : 0) || order.indexOf(a.type) - order.indexOf(b.type));
  const lines = [`### ${T.digestTitle(fresh.length)} · ${now.slice(0, 16).replace('T', ' ')} UTC`, ''];
  for (const e of sorted.slice(0, 60)) lines.push(`- ${e.notable ? '⭐ ' : ''}[${eventText(e, lang).replace(/([[\]])/g, '\\$1')}](${eventUrl(e)})`);
  if (sorted.length > 60) lines.push(`- … +${sorted.length - 60}`);
  lines.push('', `[${T.dashboard}](https://zoliqua.github.io/Star-Tracker/) · [RSS](https://zoliqua.github.io/Star-Tracker/api/rss.${lang === 'en' ? '' : lang + '.'}xml)`);
  await writeFile(process.env.NOTIFY_FILE, lines.join('\n') + '\n');
}

// Summary for the GitHub Actions run page.
if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [`## Star-Tracker — ${now}`, '', `${totals.stars} star · ${totals.forks} fork · ${totals.issues} issue · ${totals.prs} PR`, ''];
  for (const e of fresh) lines.push(`- **${e.type}** ${e.repo} ${e.actor ? '@' + e.actor : ''} ${e.title || ''}`);
  if (!fresh.length) lines.push('_Nincs új változás._');
  await writeFile(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n', { flag: 'a' });
}
if (starFailures.length) {
  console.error(`Stargazers could not be read for ${starFailures.length} repo(s). ` +
    'GitHub lists stargazers only to the owner: GH_PAT must be a classic token with the public_repo (or repo) scope.');
  process.exitCode = 1;
}
if (failures.length) {
  console.error(`${failures.length} repo check(s) failed; their previous snapshot was kept.`);
  process.exitCode = 1; // red run => GitHub emails the owner
}
