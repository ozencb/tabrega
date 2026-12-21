import Database from 'better-sqlite3'

export const LIBRARY_ID = 1
export const LINKED_FILES_ID = 2

const SCHEMA = `
  CREATE TABLE sources (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    url TEXT UNIQUE,
    fetched_at TEXT,
    error TEXT
  ) STRICT;
  CREATE TABLE songs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_id INTEGER NOT NULL REFERENCES sources ON DELETE CASCADE,
    path TEXT NOT NULL,
    title TEXT NOT NULL,
    artist TEXT NOT NULL DEFAULT '',
    album TEXT NOT NULL DEFAULT '',
    copyright TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    license TEXT NOT NULL DEFAULT '',
    hash TEXT,
    mtime_ms REAL,
    size INTEGER,
    url TEXT,
    search TEXT NOT NULL,
    missing INTEGER NOT NULL DEFAULT 0,
    UNIQUE (source_id, path)
  ) STRICT;
  CREATE INDEX songs_url ON songs (url);
  CREATE TABLE favorites (
    song_id INTEGER PRIMARY KEY REFERENCES songs ON DELETE CASCADE
  ) STRICT;
  CREATE TABLE player_state (
    song_id INTEGER PRIMARY KEY REFERENCES songs ON DELETE CASCADE,
    state TEXT NOT NULL,
    opened_at TEXT NOT NULL
  ) STRICT;
  CREATE TABLE setlists (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL
  ) STRICT;
  CREATE TABLE setlist_songs (
    setlist_id INTEGER NOT NULL REFERENCES setlists ON DELETE CASCADE,
    song_id INTEGER NOT NULL REFERENCES songs ON DELETE CASCADE,
    position INTEGER NOT NULL,
    PRIMARY KEY (setlist_id, position)
  ) STRICT;
  CREATE INDEX setlist_songs_song ON setlist_songs (song_id);
  INSERT INTO sources (id, kind, name) VALUES
    (${LIBRARY_ID}, 'library', 'My library'),
    (${LINKED_FILES_ID}, 'files', 'Linked files');
  PRAGMA user_version = 1;
`

export function openDb(file: string): Database.Database {
  const db = new Database(file)
  db.pragma('journal_mode = WAL')
  db.pragma('synchronous = NORMAL')
  db.pragma('foreign_keys = ON')
  const version = db.pragma('user_version', { simple: true })
  if (version === 0) db.transaction(() => db.exec(SCHEMA))()
  else if (version !== 1) throw new Error(`${file} was made by a newer version of Tabrega.`)
  return db
}
