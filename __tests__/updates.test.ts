import { newerBuild, parseBuildNumber } from '@/features/updates/api';
import { inviteMessage } from '@/lib/config';

describe('update check', () => {
  it('reads the build number from a release tag', () => {
    expect(parseBuildNumber('build-12')).toBe(12);
    expect(parseBuildNumber('v1.2')).toBeNull();
    expect(parseBuildNumber(undefined)).toBeNull();
  });
  it('reports only a strictly newer build', () => {
    expect(newerBuild('build-9', 8, 'https://x')).toEqual({ build: 9, url: 'https://x' });
    expect(newerBuild('build-8', 8)).toBeNull();
    expect(newerBuild('build-7', 8)).toBeNull();
    expect(newerBuild('build-9', null)).toBeNull();
    expect(newerBuild('weird', 8)).toBeNull();
  });
});

describe('invite message', () => {
  it('tells the person how to install and sign up with the invited email', () => {
    const m = inviteMessage('  Asha@Example.com ', 'https://dl');
    expect(m).toContain('https://dl');
    expect(m).toContain('Use this email: asha@example.com');
    expect(m).toContain('Create account');
  });
});
