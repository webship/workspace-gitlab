# @webship.co/workspace-gitlab

<!-- links:start -->
**Links:** [npm](https://www.npmjs.com/package/@webship.co/workspace-gitlab) · [GitHub](https://github.com/webship/workspace-gitlab) · [Issues](https://github.com/webship/workspace-gitlab/issues) · [Releases](https://github.com/webship/workspace-gitlab/releases) · [Docs](https://webship.co/docs/webship-workspace/1.0.x/plugins/gitlab) · [Webship Workspace](https://webship.co/docs/webship-workspace/1.0.x)
<!-- links:end -->

GitLab for the [Webship Workspace](https://github.com/webship/workspace) dashboard: the **GITLAB**
menu on every project whose git remote is on GitLab (open the repository, the open issues and
merge requests, open one from the current branch, copy the clone URL), the repository chip on the
card, "Clone a repository" when a new folder is made, and the credential the dashboard uses for the
host. A provider of [`@webship.co/workspace-forge`](https://github.com/webship/workspace-forge).

The lists come from the GitLab REST API (`/api/v4/projects/<path>/issues`, `/merge_requests`) with the token as `PRIVATE-TOKEN`, so they work with or without `glab`; a merge request from the current branch is `glab mr create --fill` in a terminal in the project (glab reads `GITLAB_HOST` and `GITLAB_TOKEN`). The hosts are a setting, `hosts:`: git.drupalcode.org (where the Webship projects live) and gitlab.com by default, and a project is matched at whichever its remote points to, with the token of that host only (`token:` for the first, `tokens:` by host for the others). A row whose remote is on a GitLab host that is not listed says which host to add. The work items use the first host. The older `host:` is read as a list of one, and the old `git.drupal` block of settings.yml is carried into the plugin's file on install.

## The issues as work items

The plugin is also a provider of the tracker family, [`@webship.co/workspace-tracker`](https://github.com/webship/workspace-tracker).
With a token set, **GITLAB → Issues — get, analyze, work…** takes the place of the plain issues list. It opens the issues
of the project as work items:

- the views: open, mine, assigned to someone, the current milestone (iterations are a paid feature), the board (its label
  lists) and a search;
- one issue: each author's standing from their project membership (Developer and above are inside; Guests and Reporters,
  who can open issues, are not), Analyze (read-only), Do the work, Result and Runs.

**Do the work** reads the issue once into a spec under `specs/`, as data. The workspace's author role (Claude Code by default)
then works it on a new branch from the project's default branch, or in a worktree, in a screen session you watch. With
`tracker.allow_writes: true`, the Result tab previews a **draft** merge request and a note. Nothing is posted until you
click; the dashboard pushes with the token through git's askpass. Time tracking (a worklog with its summary), closing and
reopening, moving to a board list, labels, an assignee and new issues are there too, each a line in `actions.log`. Epics
are not in the Community Edition, so none is offered.

`scheme: http` serves a GitLab of your own on a local address without TLS (`http://127.0.0.1:8929`).

The session holds no token and never pushes or posts. An issue opened, or last edited, by someone below Developer is
analyze-only unless you confirm it by that name. **Do the work only on issues you trust.** The guards, the sandbox and
every `tracker:` key are in the tracker's README.

## Install

```bash
cd ~/workspace
bash core/scripts/plugins.sh --require @webship.co/workspace-gitlab
bash core/scripts/plugins.sh --activate gitlab --with-needs
bash core/scripts/plugins.sh --install gitlab      # carries the git.drupal block of settings.yml into plugin.gitlab.settings.yml
bash core/scripts/plugins.sh --configure gitlab
```

Or the same steps with the core's command line, from the workspace: `webship-workspace plugin require gitlab --with-needs`, then `plugin activate`, `plugin install` (and `plugin configure`) with the same name.

The same four steps are buttons on the dashboard's **Settings → Plugins** page.

## The items it carries

The workspace is container-based (DDEV by default). Each item lands in the folder of its kind, when
that folder is an active workspace folder, is listed there like any other item, and is installed
into Claude Code from there:

| What | Lands in | What it is for |
| --- | --- | --- |
| The agent `gitlab-issue-mr-worker` | `ai-agents/` | Works an issue to a merge request the Webship way: the issue template, a branch, the merge request with the Checkpoints list last, the pipeline |
| The skill `gitlab-forge` | `ai-skills/` | What each entry of the GITLAB menu does, the REST call or `glab` command behind it, the keys of `plugin.gitlab.settings.yml` |
| The command `/gitlab-status` | `ai-commands/` | `/gitlab-status <project>`: the project, the branch, the open issues and merge requests, the pipeline. Read-only |
| The prompt `gitlab-issue-to-mr` | `ai-prompts/` | The launch command of a session that works one issue to a merge request |

The plugin places no `cmd-*.sh`: in a project's folder `glab issue list`, `glab mr list` and `glab mr create --source-branch <branch> --fill` are the terminal commands, and a wrapper would add nothing to them. A project that carries a webship-js suite is tested by the workspace's own `cmd-tools-testing.sh <project> --run`, which the agent and the prompt use when it is there.

The item bodies are plain Markdown any AI command-line assistant can follow; Claude Code is the default shape (the frontmatter, the launch command of the prompt).

How the items are laid out and checked: [docs/plugin-items-pattern.md](docs/plugin-items-pattern.md).

## What it needs

On the machine this plugin needs `glab` (https://gitlab.com/gitlab-org/cli#installation), and its manifest says so (`needs.commands`). The workspace reports it and never installs it:

```bash
bash core/scripts/plugins.sh --check gitlab      # found, with its version, or missing, with how to install it
webship-workspace doctor                        # the same for the core and every plugin
```

It also needs the AI folders its items are placed in (`needs`): `ai-agents`, `ai-skills`, `ai-commands` and `ai-prompts`. `--require` says so, `--activate` and `--install` stop until the workspace has them, and `--with-needs` adds what is missing first. A kind whose folder is not an active workspace folder is skipped, and the install says so. It needs no sites folder: its menu is on the project rows of whatever folders the workspace has.

## What the package holds

| Path | What it is |
| --- | --- |
| `src/index.ts` | `register(api)`: `registerForge(api, gitlabProvider(api))` |
| `src/lib/provider.ts` | The GitLab provider: the host, the credential, how a remote reads, the pages, the issue and request lists, the clone URL |
| `config/plugin.gitlab.settings.yml` | The settings template |
| `scripts/host-install.sh` | The host side: the CLI and the credential check |
| `ai/agents/gitlab-issue-mr-worker.md` | The agent `gitlab-issue-mr-worker` |
| `ai/skills/gitlab-forge/` | The skill `gitlab-forge` |
| `ai/commands/gitlab-status.md` | The command `/gitlab-status` |
| `ai/prompts/gitlab-issue-to-mr.md` | The prompt `gitlab-issue-to-mr` |
| `tests/items.test.ts` | The shape of every item, and that it names nothing the plugin does not have |

The `workspacePlugin` block in `package.json` is the manifest the installer reads.

## Languages

The strings this plugin draws are in `i18n/en.json`, written from the sources by the core's extractor, and translated in `i18n/ar.json`, which the manifest's `translations` ships. On a dashboard drawn in Arabic the plugin's menus, pages and settings labels are in Arabic; an older dashboard shows the English text.

After changing a text a person reads, run `WORKSPACE_APP=<core>/core/workspace-app npm run i18n` and add its translation to each catalog: `npm test` fails on a string that is not in the catalogs.

The name of this plugin's menu button can be the owner's: `label` in its settings, one string or one per language (`label: { en: Acme Cloud, ar: … }`); empty keeps the provider's name.

The words for its items can be the owner's: `labels` (`item`, `items`) in its settings, each one string or one per language (`item: { en: request, ar: … }`); empty keeps the provider's words.

## Sponsor

Webship-js, its step packs, Webship Workspace and its plugins are free and open source. If they help your team, please [sponsor Webship](https://webship.co/sponsor). Sponsorship keeps them working with every new release of the platforms they test.
