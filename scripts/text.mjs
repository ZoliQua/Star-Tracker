// Plain-text wording of change events in English, German and Hungarian.
// Shared by the notification digest (notify) and the RSS feeds (feed.mjs).

export const LANGS = ['en', 'de', 'hu'];
const short = (full) => full.split('/')[1] ?? full;

export const TEXT = {
  en: {
    title: 'Star-Tracker',
    rssTitle: 'Star-Tracker: changes in ZoliQua’s repositories',
    rssDesc: 'New stars, forks, fork progress, issues and pull requests, checked twice a day.',
    digestTitle: (n) => `${n} new change${n === 1 ? '' : 's'}`,
    notable: (f) => `notable stargazer, ${f} followers`,
    dashboard: 'Dashboard',
    ev: {
      star: (e) => `${e.actor} starred ${short(e.repo)}`,
      unstar: (e) => `${e.actor} removed their star from ${short(e.repo)}`,
      fork: (e) => `${e.actor} forked ${short(e.repo)}`,
      fork_deleted: (e) => `${e.actor} deleted their fork of ${short(e.repo)}`,
      fork_progress: (e) => `${e.title} is ${e.ahead_by} commit${e.ahead_by === 1 ? '' : 's'} ahead of ${short(e.repo)}`,
      issue_opened: (e) => `${e.actor} opened issue #${e.number} “${e.title}” in ${short(e.repo)}`,
      issue_closed: (e) => `Issue #${e.number} “${e.title}” closed in ${short(e.repo)}`,
      pr_opened: (e) => `${e.actor} opened pull request #${e.number} “${e.title}” in ${short(e.repo)}`,
      pr_merged: (e) => `Pull request #${e.number} “${e.title}” merged in ${short(e.repo)}`,
      pr_closed: (e) => `Pull request #${e.number} “${e.title}” closed without merging in ${short(e.repo)}`,
      repo_removed: (e) => `${short(e.repo)} is no longer visible`,
    },
  },
  de: {
    title: 'Star-Tracker',
    rssTitle: 'Star-Tracker: Änderungen in den Repositories von ZoliQua',
    rssDesc: 'Neue Sterne, Forks, Fork-Fortschritt, Issues und Pull Requests, zweimal täglich geprüft.',
    digestTitle: (n) => `${n} neue Änderung${n === 1 ? '' : 'en'}`,
    notable: (f) => `bemerkenswerter Stargazer, ${f} Follower`,
    dashboard: 'Dashboard',
    ev: {
      star: (e) => `${e.actor} hat ${short(e.repo)} einen Stern gegeben`,
      unstar: (e) => `${e.actor} hat den Stern von ${short(e.repo)} entfernt`,
      fork: (e) => `${e.actor} hat ${short(e.repo)} geforkt`,
      fork_deleted: (e) => `${e.actor} hat den Fork von ${short(e.repo)} gelöscht`,
      fork_progress: (e) => `${e.title} ist ${short(e.repo)} ${e.ahead_by} Commit${e.ahead_by === 1 ? '' : 's'} voraus`,
      issue_opened: (e) => `${e.actor} hat Issue #${e.number} „${e.title}“ in ${short(e.repo)} eröffnet`,
      issue_closed: (e) => `Issue #${e.number} „${e.title}“ in ${short(e.repo)} geschlossen`,
      pr_opened: (e) => `${e.actor} hat Pull Request #${e.number} „${e.title}“ in ${short(e.repo)} eröffnet`,
      pr_merged: (e) => `Pull Request #${e.number} „${e.title}“ in ${short(e.repo)} gemergt`,
      pr_closed: (e) => `Pull Request #${e.number} „${e.title}“ in ${short(e.repo)} ohne Merge geschlossen`,
      repo_removed: (e) => `${short(e.repo)} ist nicht mehr sichtbar`,
    },
  },
  hu: {
    title: 'Star-Tracker',
    rssTitle: 'Star-Tracker: változások ZoliQua repóiban',
    rssDesc: 'Új starok, forkok, fork-fejlesztések, issue-k és PR-ek, naponta kétszer ellenőrizve.',
    digestTitle: (n) => `${n} új változás`,
    notable: (f) => `kiemelt stargazer, ${f} követő`,
    dashboard: 'Dashboard',
    ev: {
      star: (e) => `${e.actor} starolta: ${short(e.repo)}`,
      unstar: (e) => `${e.actor} visszavonta a starját: ${short(e.repo)}`,
      fork: (e) => `${e.actor} forkolta: ${short(e.repo)}`,
      fork_deleted: (e) => `${e.actor} törölte a forkját: ${short(e.repo)}`,
      fork_progress: (e) => `${e.title} ${e.ahead_by} committal jár előrébb, mint ${short(e.repo)}`,
      issue_opened: (e) => `${e.actor} új issue-t nyitott (#${e.number} „${e.title}”): ${short(e.repo)}`,
      issue_closed: (e) => `Issue lezárva (#${e.number} „${e.title}”): ${short(e.repo)}`,
      pr_opened: (e) => `${e.actor} PR-t nyitott (#${e.number} „${e.title}”): ${short(e.repo)}`,
      pr_merged: (e) => `PR merge-elve (#${e.number} „${e.title}”): ${short(e.repo)}`,
      pr_closed: (e) => `PR lezárva merge nélkül (#${e.number} „${e.title}”): ${short(e.repo)}`,
      repo_removed: (e) => `${short(e.repo)} már nem látható`,
    },
  },
};

export function eventText(e, lang = 'en') {
  const t = TEXT[lang] || TEXT.en;
  const base = (t.ev[e.type] || ((x) => `${x.type}: ${short(x.repo)}`))(e);
  return e.notable ? `${base} (${t.notable(e.notable)})` : base;
}

export function eventUrl(e) {
  if (e.url) return e.url;
  return `https://github.com/${e.repo}`;
}
