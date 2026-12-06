import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import JSZip from 'jszip';

export interface BookMeta {
  id: string;
  title: string;
  author: string;
  coverDataUrl: string | null;
  fileName: string;
  addedAt: number;
  lastReadAt: number;
  chapterIndex: number;
  pageInChapter: number;
  totalChapters: number;
  progressPercent: number;
}

function resolveZipRelative(baseDir: string, relHref: string): string {
  const cleanHref = decodeURIComponent(relHref.split('#')[0].split('?')[0]);
  if (!baseDir) return cleanHref.replace(/^\/+/, '');
  const joined = path.posix.normalize(path.posix.join(baseDir, cleanHref));
  return joined.replace(/^\/+/, '');
}

function guessMime(filePath: string): string {
  const l = filePath.toLowerCase();
  if (l.endsWith('.jpg') || l.endsWith('.jpeg')) return 'image/jpeg';
  if (l.endsWith('.png')) return 'image/png';
  if (l.endsWith('.webp')) return 'image/webp';
  if (l.endsWith('.svg')) return 'image/svg+xml';
  if (l.endsWith('.gif')) return 'image/gif';
  return 'image/png';
}

async function extractEpubQuickMeta(buf: Buffer, fallbackFileName: string): Promise<{
  title: string;
  author: string;
  coverDataUrl: string | null;
  totalChapters: number;
}> {
  let title = path.basename(fallbackFileName, path.extname(fallbackFileName));
  let author = '';
  let coverDataUrl: string | null = null;
  let totalChapters = 1;

  try {
    const zip = await JSZip.loadAsync(buf);
    const containerEntry = zip.file('META-INF/container.xml');
    if (!containerEntry) return { title, author, coverDataUrl, totalChapters };

    const containerXml = await containerEntry.async('string');
    const opfMatch = containerXml.match(/full-path=["']([^"']+)["']/i);
    if (!opfMatch) return { title, author, coverDataUrl, totalChapters };

    const opfPath = opfMatch[1];
    const opfEntry = zip.file(opfPath);
    if (!opfEntry) return { title, author, coverDataUrl, totalChapters };

    const opfXml = await opfEntry.async('string');
    const opfDir = path.posix.dirname(opfPath) === '.' ? '' : path.posix.dirname(opfPath);

    const titleMatch = opfXml.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i);
    if (titleMatch && titleMatch[1].trim()) {
      title = titleMatch[1].replace(/<[^>]+>/g, '').trim();
    }

    const authorMatch = opfXml.match(/<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i);
    if (authorMatch && authorMatch[1].trim()) {
      author = authorMatch[1].replace(/<[^>]+>/g, '').trim();
    }

    const itemrefs = opfXml.match(/<itemref\b[^>]*>/gi);
    if (itemrefs && itemrefs.length > 0) {
      totalChapters = itemrefs.length;
    }

    // Parse manifest items for cover image
    const manifestItems: Array<{ id: string; href: string; mediaType: string; properties: string }> = [];
    const itemRegex = /<item\b([^>]+)\/?>/gi;
    let m: RegExpExecArray | null;
    while ((m = itemRegex.exec(opfXml)) !== null) {
      const attrs = m[1];
      const id = attrs.match(/\bid=["']([^"']+)["']/i)?.[1] || '';
      const href = attrs.match(/\bhref=["']([^"']+)["']/i)?.[1] || '';
      const mediaType = attrs.match(/\bmedia-type=["']([^"']+)["']/i)?.[1] || '';
      const properties = attrs.match(/\bproperties=["']([^"']+)["']/i)?.[1] || '';
      manifestItems.push({ id, href, mediaType, properties });
    }

    let coverItem = manifestItems.find((it) => /\bcover-image\b/i.test(it.properties));
    if (!coverItem) {
      const metaCoverId =
        opfXml.match(/<meta\b[^>]*name=["']cover["'][^>]*content=["']([^"']+)["']/i)?.[1] ||
        opfXml.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*name=["']cover["']/i)?.[1];
      if (metaCoverId) {
        coverItem = manifestItems.find((it) => it.id === metaCoverId);
      }
    }
    if (!coverItem) {
      coverItem = manifestItems.find(
        (it) => it.mediaType.startsWith('image/') && /cover/i.test(it.id + ' ' + it.href)
      );
    }

    if (coverItem && coverItem.href) {
      const coverZipPath = resolveZipRelative(opfDir, coverItem.href);
      const coverFile = zip.file(coverZipPath);
      if (coverFile) {
        const b64 = await coverFile.async('base64');
        const mime = coverItem.mediaType || guessMime(coverZipPath);
        coverDataUrl = `data:${mime};base64,${b64}`;
      }
    }
  } catch {
    // Fallback to filename metadata
  }

  return { title, author, coverDataUrl, totalChapters };
}

export class LibraryStore {
  private readonly booksDir: string;
  private readonly indexPath: string;
  private books: BookMeta[] = [];

  constructor(userDataDir: string) {
    this.booksDir = path.join(userDataDir, 'books');
    this.indexPath = path.join(userDataDir, 'library.json');
    fs.mkdirSync(this.booksDir, { recursive: true });
    this.load();
  }

  private load(): void {
    if (!fs.existsSync(this.indexPath)) {
      this.books = [];
      return;
    }
    try {
      const raw = JSON.parse(fs.readFileSync(this.indexPath, 'utf8'));
      this.books = Array.isArray(raw) ? raw : [];
    } catch {
      this.books = [];
    }
  }

  private save(): void {
    fs.writeFileSync(this.indexPath, JSON.stringify(this.books, null, 2), 'utf8');
  }

  getAll(): BookMeta[] {
    return [...this.books].sort((a, b) => b.lastReadAt - a.lastReadAt || b.addedAt - a.addedAt);
  }

  async addFromBuffer(fileName: string, buffer: Buffer): Promise<BookMeta> {
    const id = crypto.randomUUID();
    const targetPath = path.join(this.booksDir, `${id}.epub`);
    fs.writeFileSync(targetPath, buffer);

    const extracted = await extractEpubQuickMeta(buffer, fileName);
    const now = Date.now();
    const meta: BookMeta = {
      id,
      title: extracted.title,
      author: extracted.author,
      coverDataUrl: extracted.coverDataUrl,
      fileName,
      addedAt: now,
      lastReadAt: now,
      chapterIndex: 0,
      pageInChapter: 0,
      totalChapters: extracted.totalChapters,
      progressPercent: 0,
    };

    this.books.unshift(meta);
    this.save();
    return meta;
  }

  async addFromPath(filePath: string): Promise<BookMeta> {
    const buf = fs.readFileSync(filePath);
    return this.addFromBuffer(path.basename(filePath), buf);
  }

  readBookBuffer(bookId: string): Buffer {
    const filePath = path.join(this.booksDir, `${bookId}.epub`);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Book file not found: ${bookId}`);
    }
    return fs.readFileSync(filePath);
  }

  updateProgress(
    bookId: string,
    patch: {
      chapterIndex: number;
      pageInChapter: number;
      totalChapters: number;
      progressPercent: number;
      title?: string;
      author?: string;
      coverDataUrl?: string | null;
    }
  ): BookMeta | null {
    const idx = this.books.findIndex((b) => b.id === bookId);
    if (idx === -1) return null;
    const current = this.books[idx];
    const updated: BookMeta = {
      ...current,
      chapterIndex: patch.chapterIndex,
      pageInChapter: patch.pageInChapter,
      totalChapters: patch.totalChapters,
      progressPercent: Math.max(0, Math.min(100, Math.round(patch.progressPercent))),
      lastReadAt: Date.now(),
      ...(patch.title ? { title: patch.title } : {}),
      ...(patch.author !== undefined ? { author: patch.author } : {}),
      ...(patch.coverDataUrl !== undefined ? { coverDataUrl: patch.coverDataUrl } : {}),
    };
    this.books[idx] = updated;
    this.save();
    return updated;
  }

  delete(bookId: string): void {
    this.books = this.books.filter((b) => b.id !== bookId);
    this.save();
    const filePath = path.join(this.booksDir, `${bookId}.epub`);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }

  mergeBookProgress(
    incoming: Array<{
      title: string;
      fileName: string;
      chapterIndex: number;
      pageInChapter: number;
      totalChapters: number;
      progressPercent: number;
      lastReadAt: number;
    }>
  ): number {
    let updatedBooks = 0;
    for (const item of incoming || []) {
      const target = this.books.find(
        (b) => b.fileName === item.fileName || (item.title && b.title === item.title)
      );
      if (target && (item.lastReadAt || 0) > (target.lastReadAt || 0)) {
        target.chapterIndex = item.chapterIndex;
        target.pageInChapter = item.pageInChapter;
        target.totalChapters = item.totalChapters || target.totalChapters;
        target.progressPercent = Math.max(0, Math.min(100, Math.round(item.progressPercent)));
        target.lastReadAt = item.lastReadAt;
        updatedBooks++;
      }
    }
    if (updatedBooks > 0) this.save();
    return updatedBooks;
  }
}
