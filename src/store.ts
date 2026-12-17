import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { listFields, normalizePage, type PageInput, type PageRecord, type SectionRecord } from "./records.js";

export const databasePath = process.env.SAASPO_DB || join(homedir(), ".local", "share", "saaspo-mcp", "directory.sqlite");

const scalarFields = ["id", "slug", "name", "company", "title", "description", "websiteUrl", "sourceUrl",
  "iconUrl", "screenshotUrl", "pageType", "dateAdded", "publishedAt", "lastUpdated",
  "screenshotDesktop", "screenshotMobile", "screenshotFullPage", "ogImage"] as const;

export class Directory {
  readonly db: DatabaseSync;

  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA foreign_keys=ON;
      PRAGMA journal_mode=WAL;
      PRAGMA busy_timeout=30000;
      CREATE TABLE IF NOT EXISTS companies(id INTEGER PRIMARY KEY, domain TEXT NOT NULL UNIQUE);
      CREATE TABLE IF NOT EXISTS pages(
        ${scalarFields.map((key) => `${key} TEXT${key === "id" ? " PRIMARY KEY" : key === "slug" || key === "sourceUrl" ? " NOT NULL UNIQUE" : ""}`).join(",")},
        company_id INTEGER REFERENCES companies(id)
      );
      CREATE INDEX IF NOT EXISTS pages_company ON pages(company_id);
      CREATE INDEX IF NOT EXISTS pages_type ON pages(pageType);
      CREATE TABLE IF NOT EXISTS metadata(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, value TEXT NOT NULL, UNIQUE(kind,value));
      CREATE TABLE IF NOT EXISTS page_metadata(
        page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
        metadata_id INTEGER NOT NULL REFERENCES metadata(id), position INTEGER NOT NULL,
        PRIMARY KEY(page_id,metadata_id)
      );
      CREATE INDEX IF NOT EXISTS metadata_pages ON page_metadata(metadata_id,page_id);
      CREATE TABLE IF NOT EXISTS sections(slug TEXT PRIMARY KEY, title TEXT NOT NULL, company TEXT NOT NULL, sectionType TEXT);
      CREATE TABLE IF NOT EXISTS section_metadata(
        section_slug TEXT NOT NULL REFERENCES sections(slug) ON DELETE CASCADE,
        metadata_id INTEGER NOT NULL REFERENCES metadata(id), position INTEGER NOT NULL,
        PRIMARY KEY(section_slug,metadata_id)
      );
      CREATE INDEX IF NOT EXISTS metadata_sections ON section_metadata(metadata_id,section_slug);
      CREATE TABLE IF NOT EXISTS jobs(
        url TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, error TEXT
      );
    `);
  }

  transaction<T>(run: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = run();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private save(page: PageRecord): void {
    let companyId: number | bigint | null = null;
    if (page.domain) {
      this.db.prepare("INSERT OR IGNORE INTO companies(domain) VALUES (?)").run(page.domain);
      companyId = this.db.prepare("SELECT id FROM companies WHERE domain=?").get(page.domain)!.id as number;
    }
    const columns = [...scalarFields, "company_id"];
    this.db.prepare(`INSERT INTO pages(${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})
      ON CONFLICT(id) DO UPDATE SET ${columns.slice(1).map((key) => `${key}=excluded.${key}`).join(",")}`)
      .run(...scalarFields.map((key) => page[key]), companyId);
    this.db.prepare("DELETE FROM page_metadata WHERE page_id=?").run(page.id);
    for (const kind of listFields) {
      page[kind].forEach((value, position) => {
        this.db.prepare("INSERT OR IGNORE INTO metadata(kind,value) VALUES (?,?)").run(kind, value);
        const metadataId = this.db.prepare("SELECT id FROM metadata WHERE kind=? AND value=?").get(kind, value)!.id;
        this.db.prepare("INSERT INTO page_metadata VALUES (?,?,?)").run(page.id, metadataId, position);
      });
    }
  }

  seed(pages: PageInput[], fillMissing = false): void {
    this.transaction(() => {
      const stored = fillMissing ? new Map(this.pages().map((page) => [page.sourceUrl, page])) : null;
      const exists = this.db.prepare("SELECT 1 FROM pages WHERE sourceUrl=?");
      for (const input of pages) {
        let page = normalizePage(input);
        if (stored) {
          const current = stored.get(page.sourceUrl);
          if (current) {
            const merged = { ...current };
            for (const key of Object.keys(page) as (keyof PageRecord)[]) {
              const value = current[key];
              if (value === null || value === "" || (Array.isArray(value) && !value.length)) {
                Object.assign(merged, { [key]: page[key] });
              }
            }
            page = normalizePage(merged);
          }
          this.save(page);
          stored.set(page.sourceUrl, page);
          continue;
        }
        // An old bundled snapshot must never erase a freshly collected record.
        if (!exists.get(page.sourceUrl)) this.save(page);
      }
    });
  }

  pages(): PageRecord[] {
    const rows = this.db.prepare(`SELECT p.*,c.domain FROM pages p LEFT JOIN companies c ON c.id=p.company_id ORDER BY p.slug`).all();
    const values = this.db.prepare(`SELECT m.kind,m.value FROM metadata m JOIN page_metadata pm ON pm.metadata_id=m.id
      WHERE pm.page_id=? ORDER BY pm.position`);
    return rows.map((row) => {
      const input = { ...row } as unknown as PageInput;
      for (const field of listFields) input[field] = [];
      for (const item of values.all(row.id)) {
        (input[item.kind as typeof listFields[number]] as string[]).push(item.value as string);
      }
      return normalizePage(input);
    });
  }

  enqueue(urls: string[]): void {
    this.transaction(() => {
      const insert = this.db.prepare("INSERT OR IGNORE INTO jobs(url) VALUES (?)");
      for (const url of urls) insert.run(url);
    });
  }

  private saveSection(section: SectionRecord): void {
    this.db.prepare(`INSERT INTO sections VALUES (?,?,?,?) ON CONFLICT(slug) DO UPDATE SET
      title=excluded.title,company=excluded.company,sectionType=excluded.sectionType`)
      .run(section.slug, section.title, section.company, section.sectionType);
    this.db.prepare("DELETE FROM section_metadata WHERE section_slug=?").run(section.slug);
    for (const kind of ["tags", "screenshots"] as const) {
      [...new Set(section[kind])].forEach((value, position) => {
        this.db.prepare("INSERT OR IGNORE INTO metadata(kind,value) VALUES (?,?)").run(kind, value);
        const metadataId = this.db.prepare("SELECT id FROM metadata WHERE kind=? AND value=?").get(kind, value)!.id;
        this.db.prepare("INSERT INTO section_metadata VALUES (?,?,?)").run(section.slug, metadataId, position);
      });
    }
  }

  seedSections(sections: SectionRecord[]): void {
    this.transaction(() => {
      for (const section of sections) {
        if (!this.db.prepare("SELECT 1 FROM sections WHERE slug=?").get(section.slug)) this.saveSection(section);
      }
    });
  }

  sections(): SectionRecord[] {
    return this.db.prepare("SELECT * FROM sections ORDER BY slug").all().map((row) => {
      const section = { ...row, tags: [], screenshots: [] } as unknown as SectionRecord;
      const values = this.db.prepare(`SELECT m.kind,m.value FROM metadata m JOIN section_metadata sm ON sm.metadata_id=m.id
        WHERE sm.section_slug=? ORDER BY sm.position`).all(section.slug);
      for (const item of values) section[item.kind as "tags" | "screenshots"].push(item.value as string);
      return section;
    });
  }

  pending(): string[] {
    return this.db.prepare("SELECT url FROM jobs WHERE status!='done' ORDER BY url").all().map((row) => row.url as string);
  }

  complete(url: string, record: PageRecord | SectionRecord): void {
    this.transaction(() => {
      if ("sourceUrl" in record) this.save(record);
      else this.saveSection(record);
      this.db.prepare("UPDATE jobs SET status='done',attempts=attempts+1,error=NULL WHERE url=?").run(url);
    });
  }

  fail(url: string, error: string): void {
    this.db.prepare("UPDATE jobs SET status='failed',attempts=attempts+1,error=? WHERE url=?").run(error, url);
  }

  stats() {
    return {
      companies: this.db.prepare("SELECT count(DISTINCT company_id) AS count FROM pages").get()!.count,
      pages: this.db.prepare("SELECT count(*) AS count FROM pages").get()!.count,
      sections: this.db.prepare("SELECT count(*) AS count FROM sections").get()!.count,
      jobs: this.db.prepare("SELECT status,count(*) AS count,sum(attempts) AS attempts FROM jobs GROUP BY status").all(),
    };
  }

  close(): void { this.db.close(); }
}
