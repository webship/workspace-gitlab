/**
 * Several GitLab hosts (#37): with the default settings a project on gitlab.com gets its GITLAB menu, a
 * project is matched at whichever listed host its remote points to, each host's token goes only there,
 * and a row on a GitLab host that is not listed says which host to add.
 */
import test from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { register, gitlabProvider } from '../src/index';
import { hostsOf, tokenOf, hostOfUrl, unconfiguredGitlabHost, DEFAULT_HOSTS } from '../src/lib/provider';

function fakeApi(root: string, settings: Record<string, unknown>) {
  const calls: any = { rowMenus: {}, chips: [], actions: {}, forges: {}, ran: [] };
  const api: any = {
    name: 'gitlab', config: {}, capabilities: new Set(), settings: { file: 'plugin.gitlab.settings.yml', read: () => settings, set() {}, setList() {} },
    lib: {
      esc: (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string)),
      ROOT: root, workspaceDir: (ws: string) => path.join(root, ws), listProjects: (dir: string) => fs.readdirSync(dir),
      screenAction: () => {}, iconHtml: (n: string) => `<i data-icon="${n}"></i>`, NAME_RE: /^[a-zA-Z0-9_-]+$/, cliError: (s: string) => s,
      run: async (cmd: string, args: string[]) => {
        const h = args[args.indexOf('-H') + 1];
        calls.ran.push({ cmd, args, header: h && h.startsWith('@') ? fs.readFileSync(h.slice(1), 'utf8') : '' });
        return { ok: true, code: 0, stdout: '[]', stderr: '' };
      },
    },
    addRowMenu: (slot: string, spec: any, fn: any) => { calls.rowMenus[slot] = { spec, fn }; },
    addProjectChip: (fn: any) => calls.chips.push(fn), addAction: (name: string, fn: any) => { calls.actions[name] = fn; },
    addFolderSetup: () => {}, addCss: () => {}, addFragment: () => {}, addPage: () => {},
    addForge: (host: string, spec: any) => { calls.forges[host] = spec; },
  };
  return { api, calls };
}

function project(remote: string) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gitlab-hosts-'));
  const p = path.join(root, 'dev', 'site1');
  fs.mkdirSync(path.join(p, '.git'), { recursive: true });
  fs.writeFileSync(path.join(p, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  fs.writeFileSync(path.join(p, '.git', 'config'), `[remote "origin"]\n\turl = ${remote}\n`);
  return { root, p };
}

test('hostsOf: hosts as a list or a line; the older host as a list of one; the defaults otherwise', () => {
  assert.deepStrictEqual(DEFAULT_HOSTS, ['git.drupalcode.org', 'gitlab.com']);
  assert.deepStrictEqual(hostsOf({}), DEFAULT_HOSTS);
  assert.deepStrictEqual(hostsOf({ host: 'CHANGE_ME' }), DEFAULT_HOSTS);
  assert.deepStrictEqual(hostsOf({ host: 'gitlab.example.org' }), ['gitlab.example.org']);
  assert.deepStrictEqual(hostsOf({ hosts: ['GitLab.com', 'https://gitlab.gnome.org/'], host: 'ignored.example' }), ['gitlab.com', 'gitlab.gnome.org']);
  assert.deepStrictEqual(hostsOf({ hosts: 'git.drupalcode.org, gitlab.com' }), DEFAULT_HOSTS);
  assert.deepStrictEqual(hostsOf({ hosts: ['bad host; rm', 'gitlab.com'] }), ['gitlab.com']);
});

test('tokenOf: tokens by host; token is the first host\'s only; never another host\'s', () => {
  const s = { hosts: ['git.drupalcode.org', 'gitlab.com', 'gitlab.gnome.org'], token: 'first', tokens: { 'gitlab.com': 'second' } };
  assert.strictEqual(tokenOf(s, 'git.drupalcode.org'), 'first');
  assert.strictEqual(tokenOf(s, 'GITLAB.com'), 'second');
  assert.strictEqual(tokenOf(s, 'gitlab.gnome.org'), null);
  assert.strictEqual(tokenOf({ token: 'first' }, 'gitlab.com'), null, 'the default first host is git.drupalcode.org');
});

test('with the default settings a gitlab.com project is matched, and its list goes to gitlab.com with no other host\'s token', async () => {
  const { api, calls } = fakeApi(os.tmpdir(), { token: 'drupal-token' });
  const p = gitlabProvider(api);
  const repo = p.repoOf('git@gitlab.com:group/sub/proj.git', 'origin')!;
  assert.deepStrictEqual(repo, { path: 'group/sub/proj', web: 'https://gitlab.com/group/sub/proj', remote: 'origin', host: 'gitlab.com' });
  await p.listIssues(repo, api.lib, p.env() || process.env);
  assert.match(calls.ran[0].args[calls.ran[0].args.length - 1], /^https:\/\/gitlab\.com\/api\/v4\/projects\/group%2Fsub%2Fproj\/issues\?/);
  assert.ok(!calls.ran[0].args.includes('-H'), 'no header: the first host\'s token is not sent to gitlab.com');
  const d = p.repoOf('https://git.drupalcode.org/project/webship.git', 'origin')!;
  await p.listPulls(d, api.lib, process.env);
  assert.strictEqual(calls.ran[1].header, 'PRIVATE-TOKEN: drupal-token\n');
});

test('a gitlab.com token from tokens goes to gitlab.com', async () => {
  const { api, calls } = fakeApi(os.tmpdir(), { token: 'drupal-token', tokens: { 'gitlab.com': 'com-token' } });
  const p = gitlabProvider(api);
  await p.listIssues(p.repoOf('https://gitlab.com/a/b', 'origin')!, api.lib, process.env);
  assert.strictEqual(calls.ran[0].header, 'PRIVATE-TOKEN: com-token\n');
});

test('a merge request on the second host is opened there, and the first host\'s token is kept out of glab', () => {
  const { api } = fakeApi(os.tmpdir(), {});
  const p = gitlabProvider(api);
  const cmd = p.newPullCommand!(p.repoOf('git@gitlab.com:a/b.git', 'origin')!, 'feature');
  assert.match(cmd, /\[ "\$\{GITLAB_HOST\}" = 'gitlab\.com' \] \|\| unset GITLAB_TOKEN/);
  assert.match(cmd, /export GITLAB_HOST='gitlab\.com'/);
  assert.match(cmd, /glab auth status --hostname 'gitlab\.com'/);
  assert.match(cmd, /glab mr create --repo 'https:\/\/gitlab\.com\/a\/b'/);
});

test('register(): every other host is a forge with its own token only', () => {
  const { api, calls } = fakeApi(os.tmpdir(), { token: 'drupal-token', tokens: { 'gitlab.com': 'com-token' } });
  register(api);
  assert.ok(calls.forges['git.drupalcode.org'] && calls.forges['gitlab.com']);
  assert.strictEqual(calls.forges['gitlab.com'].env().GITLAB_TOKEN, 'com-token');
  assert.strictEqual(calls.forges['gitlab.com'].env().GITLAB_HOST, 'gitlab.com');
  const { api: a2, calls: c2 } = fakeApi(os.tmpdir(), { token: 'drupal-token' });
  register(a2);
  assert.strictEqual(c2.forges['gitlab.com'].env(), null, 'no gitlab.com token: the first host\'s is not offered');
});

test('the row menu: a gitlab.com project gets GITLAB with the defaults; a project on an unlisted GitLab says which host to add', () => {
  const com = project('git@gitlab.com:group/proj.git');
  const { api, calls } = fakeApi(com.root, {});
  register(api);
  const ctx: any = { key: 'dev', project: 'site1', dir: path.join(com.root, 'dev'), meta: {}, vals: () => "hx-vals='{}'", allowed: new Set(['gitlab']) };
  assert.match(String(calls.rowMenus.gitlab.fn(ctx)), /GITLAB/);
  assert.ok(calls.chips.every((c: any) => !String(c({ project: 'site1', dir: path.join(com.root, 'dev') }) || '').includes('not in GitLab hosts')));

  const gnome = project('https://gitlab.gnome.org/GNOME/gtk.git');
  const { api: a2, calls: c2 } = fakeApi(gnome.root, {});
  register(a2);
  assert.strictEqual(c2.rowMenus.gitlab.fn({ ...ctx, dir: path.join(gnome.root, 'dev') }), null, 'no menu');
  const chips = c2.chips.map((c: any) => String(c({ project: 'site1', dir: path.join(gnome.root, 'dev') }) || '')).join('');
  assert.match(chips, /gitlab\.gnome\.org: not in GitLab hosts/);
  assert.match(chips, /add it to hosts in core\/config\/plugin\.gitlab\.settings\.yml/);
  for (const d of [com.root, gnome.root]) fs.rmSync(d, { recursive: true, force: true });
});

test('hostOfUrl and unconfiguredGitlabHost: only GitLab-looking hosts, only when no listed host matches', () => {
  assert.strictEqual(hostOfUrl('git@gitlab.gnome.org:GNOME/gtk.git'), 'gitlab.gnome.org');
  assert.strictEqual(hostOfUrl('ssh://git@gitlab.example.org:2222/a/b.git'), 'gitlab.example.org');
  assert.strictEqual(hostOfUrl('https://user@gitlab.example.org/a/b'), 'gitlab.example.org');
  const gh = project('git@github.com:a/b.git');
  assert.strictEqual(unconfiguredGitlabHost(gh.p, DEFAULT_HOSTS), '', 'github.com is not a GitLab');
  fs.rmSync(gh.root, { recursive: true, force: true });
});
