import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { t } from '../../shared/i18n'
import { fold } from '../../shared/text'
import type { ActionRecord, Category, Memory } from '../../shared/types'

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS memories (
    id INTEGER PRIMARY KEY,
    category TEXT NOT NULL CHECK (category IN ('personal', 'conversacion', 'preferencia', 'tarea')),
    text TEXT NOT NULL,
    norm TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    UNIQUE (category, norm)
  );
  CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(norm, content='memories', content_rowid='id');
  CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
    INSERT INTO memories_fts(rowid, norm) VALUES (new.id, new.norm);
  END;
  CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
    INSERT INTO memories_fts(memories_fts, rowid, norm) VALUES ('delete', old.id, old.norm);
  END;
  CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE OF norm ON memories BEGIN
    INSERT INTO memories_fts(memories_fts, rowid, norm) VALUES ('delete', old.id, old.norm);
    INSERT INTO memories_fts(rowid, norm) VALUES (new.id, new.norm);
  END;
  CREATE TABLE IF NOT EXISTS actions (
    id INTEGER PRIMARY KEY, at INTEGER NOT NULL, tool TEXT NOT NULL, args TEXT NOT NULL, ok INTEGER NOT NULL, result TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`
const COLUMNS = 'm.id, m.category, m.text, m.done, m.updated_at AS updatedAt'
/** Words too common to say anything about which memory is relevant. */
const STOP = new Set('que como cual cuando donde quien por para con sin una uno los las del mis tus sus soy eres esta este eso hay muy mas the and'.split(' '))

const norm = (text: string) => fold(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export class Store {
  private db: DatabaseSync

  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec(SCHEMA)
  }

  private memories(sql: string, ...args: SQLInputValue[]): Memory[] {
    return this.db.prepare(sql).all(...args).map((r) => ({ ...r, done: !!r.done }) as unknown as Memory)
  }

  /** Saving the same thing twice refreshes it instead of duplicating it. */
  save(category: Category, text: string): void {
    const key = norm(text)
    if (!key) throw new Error(t`No hay nada que guardar.`)
    this.db
      .prepare(`INSERT INTO memories (category, text, norm, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT (category, norm) DO UPDATE SET text = excluded.text, done = 0, updated_at = excluded.updated_at`)
      .run(category, text.trim(), key, Date.now())
  }

  list(category?: Category): Memory[] {
    return category
      ? this.memories(`SELECT ${COLUMNS} FROM memories m WHERE category = ? ORDER BY done, updated_at DESC`, category)
      : this.memories(`SELECT ${COLUMNS} FROM memories m ORDER BY done, updated_at DESC`)
  }

  search(query: string, limit = 50): Memory[] {
    const terms = norm(query).split(' ').filter((w) => w.length > 2 && !STOP.has(w))
    if (!terms.length) return []
    // Quoted prefixes: user text can never be read as FTS syntax.
    const match = terms.map((t) => `"${t}"*`).join(' OR ')
    return this.memories(
      `SELECT ${COLUMNS} FROM memories_fts f JOIN memories m ON m.id = f.rowid WHERE memories_fts MATCH ? ORDER BY rank LIMIT ?`,
      match, limit,
    )
  }

  update(id: number, text: string, done: boolean): void {
    const key = norm(text)
    if (!key) throw new Error(t`El texto no puede quedar vacío.`)
    const twin = this.db.prepare('SELECT id FROM memories WHERE norm = ? AND id <> ? AND category = (SELECT category FROM memories WHERE id = ?)').get(key, id, id)
    if (twin) throw new Error(t`Ya hay un recuerdo igual.`)
    this.db.prepare('UPDATE memories SET text = ?, norm = ?, done = ?, updated_at = ? WHERE id = ?').run(text.trim(), key, done ? 1 : 0, Date.now(), id)
  }

  remove(id: number): void {
    this.db.prepare('DELETE FROM memories WHERE id = ?').run(id)
  }

  clearMemories(): void {
    this.db.exec('DELETE FROM memories')
  }

  /** All of it or nothing. */
  transaction(work: () => void): void {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      work()
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  /** From a backup. What is already here stays as it is. Returns whether it was new. */
  restore(m: Pick<Memory, 'category' | 'text' | 'done' | 'updatedAt'>): boolean {
    return this.db.prepare('INSERT INTO memories (category, text, norm, done, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
      .run(m.category, m.text.trim(), norm(m.text), m.done ? 1 : 0, m.updatedAt).changes > 0
  }

  /** Leaves nothing, not even in the free space of the file. */
  wipe(): void {
    this.transaction(() => this.db.exec('DELETE FROM memories; DELETE FROM actions; DELETE FROM kv'))
    this.db.exec("INSERT INTO memories_fts(memories_fts) VALUES ('rebuild'); VACUUM; PRAGMA wal_checkpoint(TRUNCATE)")
  }

  logAction(tool: string, args: unknown, ok: boolean, result: string): void {
    this.db.prepare('INSERT INTO actions (at, tool, args, ok, result) VALUES (?, ?, ?, ?, ?)').run(Date.now(), tool, JSON.stringify(args), ok ? 1 : 0, result.slice(0, 500))
    this.db.exec('DELETE FROM actions WHERE id <= (SELECT max(id) FROM actions) - 1000')
  }

  actions(): ActionRecord[] {
    return this.db.prepare('SELECT * FROM actions ORDER BY id DESC LIMIT 100').all().map((r) => ({ ...r, ok: !!r.ok }) as unknown as ActionRecord)
  }

  clearActions(): void {
    this.db.exec('DELETE FROM actions')
  }

  get(key: string): string | undefined {
    return this.db.prepare('SELECT value FROM kv WHERE key = ?').get(key)?.value as string | undefined
  }

  set(key: string, value: string | null): void {
    if (value === null) this.db.prepare('DELETE FROM kv WHERE key = ?').run(key)
    else this.db.prepare('INSERT INTO kv VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value)
  }

  close(): void {
    this.db.close()
  }
}
