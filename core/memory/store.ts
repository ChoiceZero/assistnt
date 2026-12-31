import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { t } from '../../shared/i18n'
import { fold } from '../../shared/text'
import type { ActionRecord, Category, Memory, Stats, Thread } from '../../shared/types'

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
  CREATE TABLE IF NOT EXISTS threads (id INTEGER PRIMARY KEY, title TEXT NOT NULL, at INTEGER NOT NULL, messages TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS orders (day TEXT PRIMARY KEY, count INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`
const COLUMNS = 'm.id, m.category, m.text, m.done, m.updated_at AS updatedAt'
/** Words too common to say anything about which memory is relevant. */
const STOP = new Set('que como cual cuando donde quien por para con sin una uno los las del mis tus sus soy eres esta este eso hay muy mas the and'.split(' '))

/** The day where the user is, not in Greenwich. */
const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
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

  /** With any of the words, the most relevant first; or only what has all of them. */
  search(query: string, limit = 50, all = false): Memory[] {
    const terms = norm(query).split(' ').filter((w) => w.length > 2 && !STOP.has(w))
    if (!terms.length) return []
    // Quoted prefixes: user text can never be read as FTS syntax.
    const match = terms.map((t) => `"${t}"*`).join(all ? ' AND ' : ' OR ')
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

  /** How many times everything has been erased. */
  wipes = 0
  /** Leaves nothing, not even in the free space of the file. */
  wipe(): void {
    this.wipes++
    this.transaction(() => this.db.exec('DELETE FROM memories; DELETE FROM actions; DELETE FROM threads; DELETE FROM orders; DELETE FROM kv'))
    this.db.exec("INSERT INTO memories_fts(memories_fts) VALUES ('rebuild'); VACUUM; PRAGMA wal_checkpoint(TRUNCATE)")
  }

  /** The conversations the user has kept, newest first. */
  threads(): Thread[] {
    return this.db.prepare('SELECT * FROM threads ORDER BY at DESC').all().map((r) => ({ ...r, kept: true, messages: JSON.parse(r.messages as string) }) as unknown as Thread)
  }
  saveThread({ id, title, at, messages }: Thread): void {
    this.db.prepare('INSERT INTO threads VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET at = excluded.at, messages = excluded.messages').run(id, title, at, JSON.stringify(messages))
  }
  removeThread(id: number): void {
    this.db.prepare('DELETE FROM threads WHERE id = ?').run(id)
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

  /** Only how many, never which. */
  countOrder(now = new Date()): void {
    this.db.prepare('INSERT INTO orders VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET count = count + 1').run(dayOf(now))
  }
  stats(now = new Date()): Omit<Stats, 'routines'> {
    const numbers = this.db.prepare(`SELECT
      (SELECT count(*) FROM memories WHERE category <> 'tarea') AS memories,
      (SELECT count(*) FROM memories WHERE category = 'tarea') AS tasks,
      (SELECT count(*) FROM memories WHERE category = 'tarea' AND done) AS tasksDone,
      (SELECT count(*) FROM actions) AS actions,
      (SELECT count(*) FROM actions WHERE ok) AS actionsOk`).get() as unknown as Omit<Stats, 'routines' | 'orders'>
    const counted = new Map(this.db.prepare('SELECT day, count FROM orders ORDER BY day DESC LIMIT 14').all().map((r) => [r.day, r.count as number]))
    const orders = Array.from({ length: 14 }, (_, i) => dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 13 + i))).map((day) => ({ day, count: counted.get(day) ?? 0 }))
    return { ...numbers, orders }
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
