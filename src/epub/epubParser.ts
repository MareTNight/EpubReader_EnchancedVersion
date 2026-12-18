import JSZip from 'jszip';

export interface EpubTocItem {
  label: string;
  href: string;
  chapterIndex: number;
}

export interface EpubChapter {
  index: number;
  id: string;
  href: string;
  title: string;
  bodyHtml: string;
  charCount: number;
  charOffsetStart: number;
}

export interface ParsedEpub {
  title: string;
  author: string;
  language: string;
  pageProgressionDirection: 'rtl' | 'ltr' | 'default';
  coverDataUrl: string | null;
  toc: EpubTocItem[];
  chapters: EpubChapter[];
  totalChars: number;
}

const SKIP_COUNT_TAGS = new Set(['RT', 'RP', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG']);

function countBodyCharacters(body: HTMLElement): number {
  const walker = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let total = 0;
  let node = walker.nextNode() as Text | null;
  while (node) {
    let skip = false;
    let p: Node | null = node.parentNode;
    while (p && p !== body) {
      if (p.nodeType === Node.ELEMENT_NODE && SKIP_COUNT_TAGS.has((p as HTMLElement).tagName.toUpperCase())) {
        skip = true;
        break;
      }
      p = p.parentNode;
    }
    if (!skip && node.nodeValue) {
      total += node.nodeValue.replace(/[\s\u3000\u200B-\u200D\uFEFF]+/g, '').length;
    }
    node = walker.nextNode() as Text | null;
  }
  return total;
}

function normalizePosix(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

function resolveRelative(baseFile: string, relHref: string): string {
  const clean = decodeURIComponent(relHref.split('#')[0].split('?')[0]);
  if (clean.startsWith('/')) return normalizePosix(clean);
  const slashIdx = baseFile.lastIndexOf('/');
  const dir = slashIdx >= 0 ? baseFile.slice(0, slashIdx) : '';
  return normalizePosix(dir ? `${dir}/${clean}` : clean);
}

function guessMime(filePath: string): string {
  const l = filePath.toLowerCase();
  if (l.endsWith('.jpg') || l.endsWith('.jpeg')) return 'image/jpeg';
  if (l.endsWith('.png')) return 'image/png';
  if (l.endsWith('.webp')) return 'image/webp';
  if (l.endsWith('.svg')) return 'image/svg+xml';
  if (l.endsWith('.gif')) return 'image/gif';
  return 'application/octet-stream';
}

function parseXml(xmlStr: string): Document {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlStr, 'application/xml');
  if (doc.querySelector('parsererror')) {
    return parser.parseFromString(xmlStr, 'text/html');
  }
  return doc;
}

function parseXhtml(htmlStr: string): Document {
  const parser = new DOMParser();
  // Try XHTML first so self-closing Japanese tags & ruby parse accurately, fallback to text/html
  const doc = parser.parseFromString(htmlStr, 'application/xhtml+xml');
  if (doc.querySelector('parsererror') || !doc.body) {
    return parser.parseFromString(htmlStr, 'text/html');
  }
  return doc;
}

export async function parseEpubBuffer(buffer: ArrayBuffer): Promise<ParsedEpub> {
  const zip = await JSZip.loadAsync(buffer);
  const containerFile = zip.file('META-INF/container.xml');
  if (!containerFile) {
    throw new Error('Invalid EPUB: missing META-INF/container.xml');
  }

  const containerDoc = parseXml(await containerFile.async('string'));
  const rootfileEl = containerDoc.querySelector('rootfile');
  const opfPath = rootfileEl?.getAttribute('full-path');
  if (!opfPath) {
    throw new Error('Invalid EPUB: missing rootfile full-path');
  }

  const opfFile = zip.file(opfPath);
  if (!opfFile) {
    throw new Error(`Invalid EPUB: OPF not found at ${opfPath}`);
  }

  const opfDoc = parseXml(await opfFile.async('string'));

  const getMetaText = (localName: string): string => {
    const el =
      opfDoc.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', localName)[0] ||
      opfDoc.querySelector(localName);
    return el?.textContent?.trim() || '';
  };

  const title = getMetaText('title') || 'Untitled EPUB';
  const author = getMetaText('creator') || '';
  const language = getMetaText('language') || 'ja';

  // Manifest
  const manifest = new Map<
    string,
    { id: string; href: string; fullPath: string; mediaType: string; properties: string }
  >();
  const itemEls = Array.from(opfDoc.querySelectorAll('manifest > item, item'));
  for (const el of itemEls) {
    const id = el.getAttribute('id') || '';
    const href = el.getAttribute('href') || '';
    const mediaType = el.getAttribute('media-type') || '';
    const properties = el.getAttribute('properties') || '';
    if (id && href) {
      manifest.set(id, {
        id,
        href,
        fullPath: resolveRelative(opfPath, href),
        mediaType,
        properties,
      });
    }
  }

  // Cover image
  let coverDataUrl: string | null = null;
  let coverItem = Array.from(manifest.values()).find((m) => /\bcover-image\b/i.test(m.properties));
  if (!coverItem) {
    const coverMeta = Array.from(opfDoc.querySelectorAll('meta')).find(
      (m) => m.getAttribute('name') === 'cover'
    );
    const coverId = coverMeta?.getAttribute('content');
    if (coverId && manifest.has(coverId)) coverItem = manifest.get(coverId);
  }
  if (coverItem) {
    const f = zip.file(coverItem.fullPath);
    if (f) {
      const b64 = await f.async('base64');
      coverDataUrl = `data:${coverItem.mediaType || guessMime(coverItem.fullPath)};base64,${b64}`;
    }
  }

  // Spine
  const spineEl = opfDoc.querySelector('spine');
  const dirAttr = spineEl?.getAttribute('page-progression-direction');
  const pageProgressionDirection: 'rtl' | 'ltr' | 'default' =
    dirAttr === 'rtl' ? 'rtl' : dirAttr === 'ltr' ? 'ltr' : 'default';

  const spineIds = Array.from(opfDoc.querySelectorAll('spine > itemref, itemref'))
    .map((el) => el.getAttribute('idref') || '')
    .filter(Boolean);

  const imageCache = new Map<string, string>();
  async function loadAssetDataUrl(zipPath: string): Promise<string | null> {
    if (imageCache.has(zipPath)) return imageCache.get(zipPath)!;
    const f = zip.file(zipPath);
    if (!f) return null;
    const b64 = await f.async('base64');
    const url = `data:${guessMime(zipPath)};base64,${b64}`;
    imageCache.set(zipPath, url);
    return url;
  }

  const chapters: EpubChapter[] = [];
  const pathToChapterIdx = new Map<string, number>();
  let cumulativeChars = 0;

  for (const idref of spineIds) {
    const item = manifest.get(idref);
    if (!item) continue;
    const f = zip.file(item.fullPath);
    if (!f) continue;

    const rawXhtml = await f.async('string');
    const doc = parseXhtml(rawXhtml);
    const body = doc.body;
    if (!body) continue;

    // Remove scripts & iframes
    for (const bad of Array.from(body.querySelectorAll('script, iframe, object, embed, style'))) {
      bad.remove();
    }

    // Inline images as data URLs
    const imgs = Array.from(body.querySelectorAll('img'));
    for (const img of imgs) {
      const src = img.getAttribute('src');
      if (!src || src.startsWith('data:') || src.startsWith('http')) continue;
      const targetPath = resolveRelative(item.fullPath, src);
      const dataUrl = await loadAssetDataUrl(targetPath);
      if (dataUrl) {
        img.setAttribute('src', dataUrl);
      }
    }

    // Inline SVG <image> tags (common for Japanese LN cover/illustration pages)
    const svgImages = Array.from(body.querySelectorAll('image'));
    for (const svgImg of svgImages) {
      const href = svgImg.getAttribute('xlink:href') || svgImg.getAttribute('href');
      if (!href || href.startsWith('data:') || href.startsWith('http')) continue;
      const targetPath = resolveRelative(item.fullPath, href);
      const dataUrl = await loadAssetDataUrl(targetPath);
      if (dataUrl) {
        svgImg.setAttribute('href', dataUrl);
        svgImg.setAttribute('xlink:href', dataUrl);
      }
    }

    // Extract chapter heading
    const heading =
      body.querySelector('h1, h2, h3')?.textContent?.replace(/\s+/g, ' ').trim() ||
      doc.querySelector('title')?.textContent?.trim() ||
      `Section ${chapters.length + 1}`;

    const chapterIdx = chapters.length;
    pathToChapterIdx.set(item.fullPath, chapterIdx);
    const charCount = countBodyCharacters(body);

    chapters.push({
      index: chapterIdx,
      id: item.id,
      href: item.fullPath,
      title: heading,
      bodyHtml: body.innerHTML,
      charCount,
      charOffsetStart: cumulativeChars,
    });
    cumulativeChars += charCount;
  }

  // Parse TOC (EPUB 3 nav.xhtml first, then EPUB 2 NCX)
  const toc: EpubTocItem[] = [];
  const navItem = Array.from(manifest.values()).find((m) => /\bnav\b/i.test(m.properties));
  if (navItem) {
    const navFile = zip.file(navItem.fullPath);
    if (navFile) {
      const navDoc = parseXhtml(await navFile.async('string'));
      const navEl =
        Array.from(navDoc.querySelectorAll('nav')).find(
          (n) => (n.getAttribute('epub:type') || n.getAttribute('type') || '').includes('toc')
        ) || navDoc.querySelector('nav');
      if (navEl) {
        const links = Array.from(navEl.querySelectorAll('a[href]'));
        for (const a of links) {
          const href = a.getAttribute('href') || '';
          const resolved = resolveRelative(navItem.fullPath, href);
          const chIdx = pathToChapterIdx.get(resolved);
          const label = a.textContent?.replace(/\s+/g, ' ').trim() || '';
          if (label && chIdx !== undefined) {
            toc.push({ label, href: resolved, chapterIndex: chIdx });
          }
        }
      }
    }
  }

  if (toc.length === 0) {
    const ncxItem = Array.from(manifest.values()).find(
      (m) => m.mediaType === 'application/x-dtbncx+xml' || m.href.toLowerCase().endsWith('.ncx')
    );
    if (ncxItem) {
      const ncxFile = zip.file(ncxItem.fullPath);
      if (ncxFile) {
        const ncxDoc = parseXml(await ncxFile.async('string'));
        const navPoints = Array.from(ncxDoc.querySelectorAll('navPoint'));
        for (const np of navPoints) {
          const label = np.querySelector('navLabel > text')?.textContent?.trim() || '';
          const src = np.querySelector('content')?.getAttribute('src') || '';
          if (!label || !src) continue;
          const resolved = resolveRelative(ncxItem.fullPath, src);
          const chIdx = pathToChapterIdx.get(resolved);
          if (chIdx !== undefined) {
            toc.push({ label, href: resolved, chapterIndex: chIdx });
          }
        }
      }
    }
  }

  if (toc.length === 0) {
    for (const ch of chapters) {
      toc.push({ label: ch.title, href: ch.href, chapterIndex: ch.index });
    }
  }

  return {
    title,
    author,
    language,
    pageProgressionDirection,
    coverDataUrl,
    toc,
    chapters,
    totalChars: cumulativeChars,
  };
}
