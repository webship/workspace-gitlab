/**
 * GitLab, as a forge provider: git.drupalcode.org and gitlab.com by default, a self-hosted instance
 * by setting (`hosts`, a list; `host`, the older key, is read as a list of one). A project is matched at
 * whichever of them its remote points to. The REST API does the lists with the token of that host from
 * plugin.gitlab.settings.yml (`tokens`, by host; `token` is the first host's), never another host's;
 * glab opens merge requests when it is there. The work items (the tracker) use the first host.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import type { PluginApi, PluginLib } from '@webship.co/workspace-plugin-api';
import { gitRemotes, repoPathAt } from '@webship.co/workspace-forge';
import type { ForgeItem, ForgeProvider, ForgeRepo } from '@webship.co/workspace-forge';

const configured = (v: unknown) => { const s = String(v == null ? '' : v).trim(); return s && s !== 'CHANGE_ME' ? s : null; };
/** One word for a shell: single-quoted. A remote or a branch name may hold `;` or `$`. */
const shq = (v: unknown) => `'${String(v).replace(/'/g, `'\\''`)}'`;

/**
 * Run `fn` with curl arguments that read these header lines from a file only this user can read, removed
 * after. On curl's command line a token is readable by every account of the machine for as long as curl
 * runs (`ps`, /proc/<pid>/cmdline); `-H @file` (curl 7.55+) keeps it off.
 */
export async function withHeaderFile<T>(headers: string[], fn: (args: string[]) => Promise<T>): Promise<T> {
  if (!headers.length) return fn([]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-curl-'));
  const file = path.join(dir, 'headers');
  fs.writeFileSync(file, `${headers.join('\n')}\n`, { mode: 0o600 });
  try { return await fn(['-H', `@${file}`]); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}


export const DEFAULT_HOSTS = ['git.drupalcode.org', 'gitlab.com'];
const normHost = (h: unknown) => String(h == null ? '' : h).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/.]+$/, '');

/** The GitLab hosts of the settings, in order: `hosts` (a list, or a comma-separated line), else `host` as a list of one, else the defaults. */
export function hostsOf(s: Record<string, unknown>): string[] {
  const raw = s.hosts;
  const list = Array.isArray(raw) ? raw : (typeof raw === 'string' && raw.trim() ? raw.split(/[,\s]+/) : null);
  const hosts = (list || (configured(s.host) ? [s.host] : DEFAULT_HOSTS)).map(normHost).filter((h) => h && configured(h) && /^[a-z0-9.-]+(:\d+)?$/.test(h));
  return [...new Set(hosts)].length ? [...new Set(hosts)] : DEFAULT_HOSTS.slice();
}

/** The token for one host: `tokens[host]`, or `token` for the first host only. A token is never used at another host. */
export function tokenOf(s: Record<string, unknown>, host: string): string | null {
  const h = normHost(host);
  const map = s.tokens && typeof s.tokens === 'object' ? (s.tokens as Record<string, unknown>) : {};
  for (const [k, v] of Object.entries(map)) if (normHost(k) === h && configured(v)) return configured(v);
  return h === hostsOf(s)[0] ? configured(s.token) : null;
}

/** The host a remote URL points to (ssh, scp-like or https spelling), or ''. */
export function hostOfUrl(url: string): string {
  const m = String(url).match(/^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([a-z0-9.-]+)(?::\d+)?[:/]/i);
  return m ? m[1].toLowerCase() : '';
}

/**
 * The GitLab-looking host of a folder's remotes that the settings do not list, or '' (#37): a row whose
 * origin is on such a host gets no GITLAB menu, and says which host to add instead of nothing.
 */
export function unconfiguredGitlabHost(projectDir: string, hosts: string[]): string {
  const urls = Object.values(gitRemotes(projectDir));
  if (urls.some((u) => hosts.some((h) => repoPathAt(h, u)))) return '';
  for (const u of urls) { const h = hostOfUrl(u); if (h && /(^|\.)gitlab\./.test(h) && !hosts.includes(h)) return h; }
  return '';
}

export function gitlabProvider(api: PluginApi): ForgeProvider {
  const settings = () => api.settings.read() || {};
  const hosts = () => hostsOf(settings());
  /** The first host: the work items, the bare group/name of a clone, the dashboard's credential. */
  const host = () => hosts()[0];
  const hostOfRepo = (repo: ForgeRepo) => (repo as ForgeRepo & { host?: string }).host || host();
  // https unless the settings say http: a GitLab of your own on a local address is often served without TLS.
  const scheme = () => (String(settings().scheme || '').trim().toLowerCase() === 'http' ? 'http' : 'https');

  // The first host's token as GITLAB_TOKEN (with GITLAB_HOST saying where it belongs); null when no host has one.
  const env = (): NodeJS.ProcessEnv | null => {
    const t = tokenOf(settings(), host());
    if (t) return { ...process.env, GITLAB_TOKEN: t, GITLAB_HOST: host() };
    return hosts().some((h) => tokenOf(settings(), h)) ? { ...process.env } : null;
  };

  async function rest(lib: PluginLib, at: string, url: string): Promise<any[]> {
    // The token of this host only, in a header file, never on curl's command line (withHeaderFile).
    const t = tokenOf(settings(), at);
    const secret = t ? [`PRIVATE-TOKEN: ${t}`] : [];
    const out = await withHeaderFile(secret, (auth) => lib.run('curl', ['-sS', '-m', '30', ...auth, url], process.env.HOME, { timeoutMs: 40 * 1000, env: process.env }));
    if (!out.ok) throw new Error(lib.cliError(String(out.stderr || out.stdout)));
    const data = JSON.parse(String(out.stdout));
    if (data && data.message && !Array.isArray(data)) throw new Error(String(data.message));
    return data;
  }

  async function list(kind: 'issues' | 'merge_requests', repo: ForgeRepo, lib: PluginLib, _e: NodeJS.ProcessEnv): Promise<ForgeItem[]> {
    const at = hostOfRepo(repo);
    const data = await rest(lib, at, `${scheme()}://${at}/api/v4/projects/${encodeURIComponent(repo.path)}/${kind}?state=opened&per_page=20&order_by=updated_at`);
    return data.map((i) => ({ number: i.iid, title: i.title, url: i.web_url, author: i.author && i.author.username, updated: i.updated_at }));
  }

  return {
    id: 'gitlab',
    label: 'GITLAB',
    title: 'GitLab',
    host,
    cli: 'glab',
    pullsLabel: 'Merge requests',
    env,
    auth: () => { const s = settings(); return { username: configured(s.username) || undefined, email: configured(s.email) || undefined, how: configured(s.token) ? 'token' : 'none' }; },
    // The first configured host the remote points to; the repository remembers it, for its lists and its merge requests.
    repoOf: (url, remote) => {
      for (const h of hosts()) { const p = repoPathAt(h, url); if (p) return { path: p, web: `${scheme()}://${h}/${p}`, remote, host: h } as ForgeRepo; }
      return null;
    },
    cloneUrl: (spec) => (/^(https?:\/\/|git@)/.test(spec) ? spec : `${scheme()}://${host()}/${spec.replace(/\.git$/, '')}.git`),
    urls: (repo) => ({ issues: `${repo.web}/-/issues`, pulls: `${repo.web}/-/merge_requests`, newIssue: `${repo.web}/-/issues/new`, newPull: (branch) => `${repo.web}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${encodeURIComponent(branch)}` }),
    listIssues: (repo, lib, e) => list('issues', repo, lib, e),
    listPulls: (repo, lib, e) => list('merge_requests', repo, lib, e),
    // glab is asked first: without it, or without a login it can use at this host, nothing is pushed and the line says
    // which step is missing. Then the branch goes to the remote the repository was found on (not always origin), and
    // the merge request is opened on that repository, not on whichever one glab would read from the folder.
    newPullCommand: (repo, branch) => { const at = hostOfRepo(repo); return [
      // A token set for another host stays out of glab: it would send it here.
      `{ [ -z "\${GITLAB_HOST:-}" ] || [ "\${GITLAB_HOST}" = ${shq(at)} ] || unset GITLAB_TOKEN; }`,
      `export GITLAB_HOST=${shq(at)}`,
      `command -v glab >/dev/null 2>&1 || { echo ${shq(`glab is not installed, and opening a merge request from here needs it: https://gitlab.com/gitlab-org/cli (then glab auth login --hostname ${at}). Or open one on ${repo.web}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${encodeURIComponent(branch)}. Nothing was pushed.`)}; exit 1; }`,
      `{ [ -n "\${GITLAB_TOKEN:-}" ] || glab auth status --hostname ${shq(at)} >/dev/null 2>&1; } || { echo ${shq(`glab is not signed in at ${at}: run glab auth login --hostname ${at}, then try again. Nothing was pushed.`)}; exit 1; }`,
      `git push -u ${shq(repo.remote)} ${shq(branch)} && glab mr create --repo ${shq(repo.web)} --source-branch ${shq(branch)} --fill`,
    ].join('; '); },
    clone: { pattern: /^[\w.-]+(\/[\w.-]+)+$|^(https?:\/\/|git@)[\w.-]+[:/][\w./-]+$/, placeholder: 'project/webship', help: 'A GitLab repository is group/name (or deeper), or its clone URL.' },
    tokenHint: 'token (the first host) or tokens (by host) in core/config/plugin.gitlab.settings.yml',
  };
}
