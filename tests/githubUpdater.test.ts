import { describe, expect, it } from 'vitest';
import {
  ALLOWED_DOWNLOAD_PREFIX,
  checkForGitHubUpdate,
  compareSemver,
  isAllowedReleaseAssetName,
  isAllowedReleaseDownloadUrl,
  parseGitHubReleaseResponse,
} from '../electron/updater/githubUpdater';

describe('GitHub Releases In-App Updater', () => {
  it('compares semantic versions accurately with or without v-prefix', () => {
    expect(compareSemver('1.4.2', '1.4.1')).toBeGreaterThan(0);
    expect(compareSemver('v1.5.0', '1.4.9')).toBeGreaterThan(0);
    expect(compareSemver('2.0.0', '1.99.99')).toBeGreaterThan(0);
    expect(compareSemver('v1.4.2', '1.4.2')).toBe(0);
    expect(compareSemver('1.4.1', '1.4.2')).toBeLessThan(0);
  });

  it('enforces strict official GitHub Releases URL and filename allowlists', () => {
    expect(
      isAllowedReleaseDownloadUrl(
        `${ALLOWED_DOWNLOAD_PREFIX}v1.4.2/Ttsu-Grammar-Reader-Setup-1.4.2.exe`
      )
    ).toBe(true);
    expect(isAllowedReleaseDownloadUrl('https://evil.example.com/setup.exe')).toBe(false);
    expect(isAllowedReleaseDownloadUrl('http://github.com/MareTNight/EpubReader_EnchancedVersion/releases/download/v1.4.2/a.exe')).toBe(false);

    expect(isAllowedReleaseAssetName('Ttsu-Grammar-Reader-Setup-1.4.2.exe')).toBe(true);
    expect(isAllowedReleaseAssetName('Ttsu-Grammar-Reader-Portable-1.4.2.exe')).toBe(true);
    expect(isAllowedReleaseAssetName('malware.exe')).toBe(false);
    expect(isAllowedReleaseAssetName('Ttsu-Grammar-Reader-Setup-1.4.2.exe.bat')).toBe(false);
  });

  it('parses GitHub release metadata and picks Setup & Portable assets safely', () => {
    const res = parseGitHubReleaseResponse(
      '1.4.1',
      {
        tag_name: 'v1.4.2',
        name: 'Ttsu Grammar Reader v1.4.2',
        html_url: 'https://github.com/MareTNight/EpubReader_EnchancedVersion/releases/tag/v1.4.2',
        body: 'In-app 1-click auto updater',
        published_at: '2026-12-30T15:20:00Z',
        assets: [
          {
            name: 'Ttsu-Grammar-Reader-Setup-1.4.2.exe',
            browser_download_url:
              'https://github.com/MareTNight/EpubReader_EnchancedVersion/releases/download/v1.4.2/Ttsu-Grammar-Reader-Setup-1.4.2.exe',
            size: 178000000,
          },
          {
            name: 'Ttsu-Grammar-Reader-Portable-1.4.2.exe',
            browser_download_url:
              'https://github.com/MareTNight/EpubReader_EnchancedVersion/releases/download/v1.4.2/Ttsu-Grammar-Reader-Portable-1.4.2.exe',
            size: 161000000,
          },
          {
            name: 'spoofed.exe',
            browser_download_url: 'https://evil.example.com/spoofed.exe',
            size: 1234,
          },
        ],
      },
      false
    );

    expect(res.hasUpdate).toBe(true);
    expect(res.latestVersion).toBe('1.4.2');
    expect(res.setupAsset?.name).toBe('Ttsu-Grammar-Reader-Setup-1.4.2.exe');
    expect(res.portableAsset?.name).toBe('Ttsu-Grammar-Reader-Portable-1.4.2.exe');

    const same = parseGitHubReleaseResponse(
      '1.4.2',
      { tag_name: 'v1.4.2', assets: [] },
      false
    );
    expect(same.hasUpdate).toBe(false);
  });

  it('handles offline / network failures gracefully without throwing', async () => {
    const failingFetch = (async () => {
      throw new Error('ENOTFOUND api.github.com');
    }) as unknown as typeof fetch;

    const res = await checkForGitHubUpdate('1.4.2', failingFetch);
    expect(res.hasUpdate).toBe(false);
    expect(res.currentVersion).toBe('1.4.2');
    expect(res.error).toContain('ENOTFOUND');
  });
});
