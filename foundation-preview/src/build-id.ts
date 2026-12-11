export interface BuildIdEnvironment {
  CF_PAGES_COMMIT_SHA?: string;
  GITHUB_SHA?: string;
  CF_PAGES?: string;
}

const fullGitRevision = /^[\da-f]{40}$/i;

function requireFullRevision(revision: string, source: string): string {
  const normalized = revision.trim();
  if (!fullGitRevision.test(normalized)) {
    throw new RangeError(`Production build could not resolve a full Git revision from ${source}.`);
  }
  return normalized.toLowerCase();
}

export function resolveBuildId(
  environment: BuildIdEnvironment,
  readGitRevision: () => string,
  mode = 'development'
): string {
  if (mode === 'pages') {
    const cloudflareCommit = environment.CF_PAGES_COMMIT_SHA?.trim();
    if (cloudflareCommit) return requireFullRevision(cloudflareCommit, 'Cloudflare Pages');
    return requireFullRevision(readGitRevision(), 'the checked-out Git revision');
  }

  const commit = environment.CF_PAGES_COMMIT_SHA?.trim()
    || environment.GITHUB_SHA?.trim();
  if (commit) return requireFullRevision(commit, 'the build environment');

  if (mode !== 'development' || environment.CF_PAGES === '1') {
    return requireFullRevision(readGitRevision(), 'the checked-out Git revision');
  }

  return 'local';
}
