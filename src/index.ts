/**
 * GitLab for Webship Workspace.
 *
 * The GITLAB menu on every project whose git remote is on GitLab (the repository, open issues,
 * open merge requests, open one from the current branch, the clone URL), the repository chip,
 * "Clone a repository" when a new folder is made, and the credential the dashboard uses for the
 * host. All of it is the forge family's surface (@webship.co/workspace-forge); this package is the
 * GitLab provider plus its settings template and host install.
 *
 * Its issues are also work items (@webship.co/workspace-tracker): "Issues — get, analyze, work…" in the GITLAB menu opens
 * the list, one issue, analyze, do the work with the workspace's AI CLI on a branch, the result and, with writes on, a
 * draft merge request, a note and a worklog, each a person's click after a preview.
 */

import fs from 'fs';
import path from 'path';
import type { PluginApi, RowContext } from '@webship.co/workspace-plugin-api';
import { registerForge } from '@webship.co/workspace-forge';
import { registerTracker } from '@webship.co/workspace-tracker';

import { gitlabProvider, hostsOf, tokenOf, unconfiguredGitlabHost } from './lib/provider';
import { gitlabTracker } from './lib/tracker';

export { gitlabProvider, gitlabTracker };

/** The AI items the installer places: agents in ai-agents/, skills in ai-skills/, commands in ai-commands/, prompts in ai-prompts/. */
export const AGENTS: string[] = ['gitlab-issue-mr-worker'];
export const SKILLS: string[] = ['gitlab-forge'];
export const AI_COMMANDS: string[] = ['gitlab-status'];
export const PROMPTS: string[] = ['gitlab-issue-to-mr'];

export function register(api: PluginApi): void {
  const forge = gitlabProvider(api);
  // The issues as work items (the tracker family): their entry goes into the GITLAB menu, so GitLab keeps one button.
  const tracker = registerTracker(api, gitlabTracker(api, forge), { menu: 'none', settingsBlock: 'tracker', typeAction: null });
  registerForge(api, { ...forge, menuItems: (ctx: RowContext) => tracker.menuItems(ctx, { header: false, whenBlocked: 'none' }) });

  // The forge family registers the first host; every other configured host answers with its own token only.
  const settings = () => (api.settings.read() || {}) as Record<string, unknown>;
  if (typeof (api as any).addForge === 'function') {
    for (const h of hostsOf(settings()).slice(1)) {
      (api as any).addForge(h, {
        label: forge.title,
        env: () => { const t = tokenOf(settings(), h); return t ? { ...process.env, GITLAB_TOKEN: t, GITLAB_HOST: h } : null; },
        auth: () => ({ ...forge.auth!(), how: tokenOf(settings(), h) ? 'token' : 'none' }),
      });
    }
  }

  // #37: a row whose origin is on a GitLab host the settings do not list gets no GITLAB menu; it says which host to add.
  const { esc, iconHtml } = api.lib as any;
  api.addProjectChip(({ project, dir }: { project: string; dir: string }) => {
    const pdir = path.join(dir, project);
    if (!fs.existsSync(path.join(pdir, '.git'))) return null;
    const h = unconfiguredGitlabHost(pdir, hostsOf(settings()));
    if (!h) return null;
    const why = `${h} is not one of the GitLab plugin's hosts: add it to hosts in core/config/${api.settings.file} for a GITLAB menu here`;
    return `<span class="proj-alias proj-plugin-link proj-gitlab-hint" title="${esc(why)}">${iconHtml('tabler:git-fork', 0.7)}<span class="pcard-chip-text">${esc(h)}: not in GitLab hosts</span></span>`;
  });
}
