import { describe, expect, it } from 'vitest';
import { resolveBuildId } from '../src/build-id.ts';

const cloudflareRevision = 'f1e2135e98c98f2b16dbb5cd98618827873f4ddf';

describe('resolving build IDs', () => {
  it('prefers the Cloudflare commit SHA over the GitHub or checkout SHA', () => {
    expect(resolveBuildId({
      CF_PAGES_COMMIT_SHA: cloudflareRevision,
      GITHUB_SHA: '0123456789abcdef0123456789abcdef01234567'
    }, () => 'abcdef0123456789abcdef0123456789abcdef01')).toBe(cloudflareRevision);
  });

  it('uses the GitHub Actions commit SHA when the Cloudflare value is absent', () => {
    expect(resolveBuildId({
      GITHUB_SHA: '0123456789abcdef0123456789abcdef01234567'
    }, () => {
      throw new Error('Git should not be read when an environment SHA is available.');
    })).toBe('0123456789abcdef0123456789abcdef01234567');
  });

  it('uses the checked-out Git SHA for Pages builds when system SHA is unavailable', () => {
    expect(resolveBuildId({ CF_PAGES: '1' }, () => cloudflareRevision)).toBe(cloudflareRevision);
  });

  it('requires the checked-out Git SHA for production builds without platform markers', () => {
    expect(resolveBuildId({}, () => cloudflareRevision, 'production')).toBe(cloudflareRevision);
  });

  it('keeps local builds labeled local without invoking Git', () => {
    expect(resolveBuildId({}, () => {
      throw new Error('Git should not be read for a local development build.');
    })).toBe('local');
  });

  it('fails Pages builds if neither environment nor Git provides a valid revision', () => {
    expect(() => resolveBuildId({}, () => 'local', 'pages'))
      .toThrow('full Git revision');
  });

  it('does not reuse a stale GitHub SHA for Pages builds without Cloudflare commit metadata', () => {
    expect(resolveBuildId({
      GITHUB_SHA: '9a70ed930fc409214b173df28d4c9772051777a8'
    }, () => 'd1b905fb7bc3129a880c7b9c17d6bfc3fb786249', 'pages'))
      .toBe('d1b905fb7bc3129a880c7b9c17d6bfc3fb786249');
  });

  it('rejects short or malformed platform revisions instead of publishing an ambiguous identifier', () => {
    expect(() => resolveBuildId({
      CF_PAGES_COMMIT_SHA: 'f1e2135'
    }, () => cloudflareRevision, 'pages')).toThrow('full Git revision');
  });
});
