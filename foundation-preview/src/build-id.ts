export interface BuildIdEnvironment {
  CF_PAGES_COMMIT_SHA?: string;
  GITHUB_SHA?: string;
  CF_PAGES?: string;
}

export function resolveBuildId(
  environment: BuildIdEnvironment,
  readGitRevision: () => string,
  mode = 'development'
): string {
  const commit = environment.CF_PAGES_COMMIT_SHA?.trim()
    || environment.GITHUB_SHA?.trim();
  if (commit) return commit.slice(0, 7);

  if (mode !== 'development' || environment.CF_PAGES === '1') {
    const revision = readGitRevision().trim();
    if (!/^[\da-f]{40}$/i.test(revision)) {
      throw new Error('Cloudflare Pages build could not resolve the checked-out Git revision.');
    }
    return revision.slice(0, 7);
  }

  return 'local';
}
