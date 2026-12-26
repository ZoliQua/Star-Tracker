# Star-Tracker feed (`star-tracker.feed/v1`)

A machine-readable view of the change log, meant for automations such as a scheduled Claude routine. It is regenerated after every check (05:00 and 17:00 UTC).

| File | URL | Contents |
|---|---|---|
| `api/feed.json` | https://zoliqua.github.io/Star-Tracker/api/feed.json | Everything below in one file. |
| `api/tasks.json` | https://zoliqua.github.io/Star-Tracker/api/tasks.json | Only the open pull requests and issues. |
| `api/rss.xml` (`rss.de.xml`, `rss.hu.xml`) | https://zoliqua.github.io/Star-Tracker/api/rss.xml | The last 60 changes as RSS 2.0; `guid` is the event `id`. |

Both are plain JSON, pretty-printed, UTF-8, no authentication. The raw files are also in the repository (`https://raw.githubusercontent.com/ZoliQua/Star-Tracker/main/api/feed.json`).

## Quick start for an agent

```sh
curl -s https://zoliqua.github.io/Star-Tracker/api/feed.json | jq '.attention'
```

1. Check `status.ok`. If it is `false`, the data may be incomplete: report `status.failed_repos` / `status.stargazers_unavailable` instead of acting.
2. Act on `attention`: each item says why it needs someone and links to it.
3. Use `new_since_last_check` for “what happened since the previous run”, `last_7_days` for a weekly digest.
4. Deduplicate across runs by `id` (events, tasks): ids are stable.

## Top level

| Field | Type | Meaning |
|---|---|---|
| `schema` | string | Always `star-tracker.feed/v1`. A breaking change gets a new version. |
| `generated_at` | ISO time | When the check ran. |
| `next_check_at` | ISO time | When the next scheduled check should run (GitHub may start it a few minutes late). |
| `owner` | string | Watched GitHub user. |
| `dashboard`, `docs` | URL | Human dashboard and this document. |
| `status` | object | `ok`, `failed_repos[]`, `stargazers_unavailable[]`. |
| `totals` | object | `repos`, `stars`, `forks`, `active_forks`, `open_issues`, `open_pull_requests`. |
| `new_since_last_check` | Event[] | Changes found by this check. |
| `last_7_days` | Event[] | Changes detected in the last 7 days, newest first. Excludes the first survey (history). |
| `attention` | Attention[] | Items that probably need action. |
| `open_tasks` | Task[] | All open pull requests and issues, newest first. |
| `active_forks` | Fork[] | Forks with commits that are not on the source's default branch, latest push first. |
| `traffic_14d` | object | `views`, `clones` (sums over all repositories) and `repos[]`: `repo`, `views_14d`, `unique_visitors_14d`, `clones_14d`, `unique_cloners_14d`, `top_referrers[]` (`referrer`, `count`, `uniques`). Most viewed first. |
| `release_downloads` | object | `total` and `repos[]`: `repo`, `total_downloads`, `releases` (count), `latest` (`tag`, `published_at`, `url`, `downloads`). |
| `notable_stargazers` | object | `min_followers` and `users[]`: `login`, `url`, `name`, `company`, `followers`, `public_repos`, `type`, `repos[]` (`repo`, `starred_at`). Most followed first. |

## Event

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Stable id: `type:repo:key:at`. |
| `type` | string | `star`, `unstar`, `fork`, `fork_deleted`, `fork_progress`, `issue_opened`, `issue_closed`, `pr_opened`, `pr_merged`, `pr_closed`, `repo_removed`. |
| `repo` | string | `owner/name` of the watched repository. |
| `at` | ISO time | When it happened (star time, creation time, merge time), or when it was detected if GitHub gives no time. |
| `detected_at` | ISO time | The check that found it. |
| `actor` | string \| null | GitHub login who did it. |
| `title`, `number`, `url` | | Issue/PR title and number, or fork name; link. |
| `notable` | number | Only on a `star` by a notable stargazer: their follower count. |
| `ahead_by`, `behind_by`, `new_commits`, `commits[]` | | Only for `fork_progress`. `commits[]`: `sha`, `message`, `author`, `date`, `url`. |

## Task

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `pr:owner/repo#12` or `issue:owner/repo#7`. |
| `kind` | string | `pull_request` or `issue`. |
| `repo`, `number`, `title`, `url` | | |
| `author` | string | Login of the author. |
| `author_is_owner` | boolean | `false` means an outside contribution or report. |
| `labels` | string[] | Label names. |
| `created_at`, `updated_at` | ISO time | |
| `age_days` | number | Whole days since creation. |
| `draft`, `head` | | Pull requests only: draft flag and `user:branch`. |
| `comments` | number | Issues only. |

## Attention

| `reason` | When |
|---|---|
| `external_pull_request` | An open, non-draft pull request from someone other than the owner. |
| `unanswered_issue` | An open issue from someone else with no comments yet. |
| `fork_with_recent_commits` | A fork that has its own commits and was pushed in the last 7 days. |

Each item has `reason`, `repo`, `url`, `title`, `since`, and `task` (task id) or `fork` (fork name).

## Example prompt for a Claude routine

> Every morning, read https://zoliqua.github.io/Star-Tracker/api/feed.json. If `status.ok` is false, tell me which repositories failed. Otherwise list the `attention` items with links, then summarise `new_since_last_check` in three lines. Skip ids you already reported.
