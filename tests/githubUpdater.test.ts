import { describe, expect, it } from 'vitest';
import {
  ALLOWED_DOWNLOAD_PREFIX,
  BUNDLED_CHANGELOG,
  checkForGitHubUpdate,
  cleanReleaseNotesBody,
  compareSemver,
  extractLocalizedReleaseNotes,
  fetchGitHubChangelog,
  isAllowedReleaseAssetName,
  isAllowedReleaseDownloadUrl,
  parseGitHubReleaseList,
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

  it('strips repetitive Windows install boilerplate and parses GitHub release logs with offline fallback', async () => {
    const cleaned = cleanReleaseNotesBody(
      [
        '### ✨ New Features',
        '- Added Update Logs modal',
        '',
        '### ⚡ Cài đặt nhanh 1-Click cho Windows (Recommended)',
        '- Tải file Setup.exe bên dưới.',
      ].join('\n')
    );
    expect(cleaned).toContain('Added Update Logs modal');
    expect(cleaned).not.toContain('Cài đặt nhanh 1-Click');

    const boilerplateOnly = cleanReleaseNotesBody(
      [
        '### ⚡ Cài đặt nhanh 1-Click cho Windows (Recommended)',
        '- Tải file Setup.exe bên dưới.',
        '',
        '**Full Changelog**: https://github.com/MareTNight/EpubReader_EnchancedVersion/compare/v1.7.2...v1.7.3',
      ].join('\n')
    );
    expect(boilerplateOnly).toBe('');

    const list = parseGitHubReleaseList([
      {
        tag_name: 'v1.8.0',
        name: 'Ttsu Grammar Reader v1.8.0 (Windows Desktop)',
        html_url: 'https://github.com/MareTNight/EpubReader_EnchancedVersion/releases/tag/v1.8.0',
        published_at: '2027-02-01T10:00:00Z',
        body: '### ✨ Big Update\n- Brand new cloud sync feature with real-time backup.',
      },
      {
        tag_name: 'v1.7.3',
        name: 'Ttsu Grammar Reader v1.7.3 (Windows Desktop)',
        html_url: 'https://github.com/MareTNight/EpubReader_EnchancedVersion/releases/tag/v1.7.3',
        published_at: '2027-01-02T11:15:00Z',
        body: '### ⚡ Cài đặt nhanh 1-Click cho Windows (Recommended)\n- Tải Setup\n\n**Full Changelog**: https://github.com/x',
      },
      {
        tag_name: 'v1.7.9-draft',
        draft: true,
        body: 'Should be skipped',
      },
    ]);
    expect(list[0].version).toBe('1.8.0');
    expect(list[0].body).toContain('Brand new cloud sync');
    const v173 = list.find((e) => e.version === '1.7.3');
    expect(v173?.body).toContain('Kitsunekko folder HTTP 503');
    expect(v173?.body).not.toContain('Cài đặt nhanh 1-Click');
    expect(list.some((e) => e.version === '1.7.9-draft')).toBe(false);
    expect(list.some((e) => e.version === '1.7.4')).toBe(true);

    // Offline fallback returns bundled changelog sorted newest first
    const failingFetch = (async () => {
      throw new Error('Offline');
    }) as unknown as typeof fetch;
    const offlineLogsVi = await fetchGitHubChangelog('1.7.5', failingFetch, 'vi');
    expect(offlineLogsVi.source).toBe('bundled');
    expect(offlineLogsVi.entries.length).toBeGreaterThanOrEqual(BUNDLED_CHANGELOG.length);
    expect(offlineLogsVi.entries[0].version).toBe('1.7.5');

    // English mode MUST strictly return pure English (zero Vietnamese diacritics!) even for legacy Vietnamese GitHub releases
    const viDiacritic = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
    const bilingualBody = [
      '<!-- lang:vi -->',
      '### ✨ Tính năng mới',
      '- Bản cập nhật tiếng Việt',
      '<!-- /lang:vi -->',
      '<!-- lang:en -->',
      '### ✨ New Features',
      '- Pure English update notes',
      '<!-- /lang:en -->',
    ].join('\n');

    expect(extractLocalizedReleaseNotes(bilingualBody, 'en').text).toContain('Pure English update notes');
    expect(extractLocalizedReleaseNotes(bilingualBody, 'en').text).not.toContain('tiếng Việt');
    expect(extractLocalizedReleaseNotes(bilingualBody, 'vi').text).toContain('Bản cập nhật tiếng Việt');
    expect(extractLocalizedReleaseNotes(bilingualBody, 'vi').text).not.toContain('Pure English');

    const enList = parseGitHubReleaseList(
      [
        {
          tag_name: 'v1.7.5',
          name: 'Ttsu Grammar Reader v1.7.5 (Windows Desktop)',
          body: bilingualBody,
        },
        {
          tag_name: 'v1.7.4',
          name: 'Ttsu Grammar Reader v1.7.4 (Windows Desktop)',
          body: '### ✨ Tính năng mới\n- Nhật ký cập nhật trong app tiếng Việt.',
        },
      ],
      'en'
    );

    for (const entry of enList) {
      expect(viDiacritic.test(entry.name), `EN title leaked VI on v${entry.version}: ${entry.name}`).toBe(false);
      expect(viDiacritic.test(entry.body), `EN body leaked VI on v${entry.version}: ${entry.body}`).toBe(false);
    }
    expect(enList.find((e) => e.version === '1.7.5')?.body).toContain('Pure English update notes');
    expect(enList.find((e) => e.version === '1.7.4')?.body).toContain('In-App Update Logs');
  });
});
