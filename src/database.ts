import * as SQLite from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';

import type {
  Album,
  AudioAttachment,
  EntryDetail,
  EntryListItem,
  EntryStatus,
} from './types';

const DATABASE_NAME = 'journal_camera.db';
const DEFAULT_ALBUM_TITLE = 'Chưa phân loại';
const DEFAULT_ALBUM_COLOR = '#2f7d6f';

type AlbumRow = {
  id: number;
  title: string;
  color: string;
  created_at: string;
};

type EntryRow = {
  id: number;
  album_id: number;
  image_uri: string;
  title: string;
  body: string;
  status: EntryStatus;
  event_at: string;
  created_at: string;
  updated_at: string;
  album_title: string;
  album_color: string;
  audio_count: number;
};

type AttachmentRow = {
  id: number;
  entry_id: number;
  name: string;
  uri: string;
  mime_type: string | null;
  created_at: string;
};

export type CreateEntryInput = {
  albumId: number;
  imageUri: string;
  title?: string;
  body?: string;
  status?: EntryStatus;
  eventAt?: string;
};

export type UpdateEntryInput = {
  albumId: number;
  title: string;
  body: string;
  status: EntryStatus;
  eventAt: string;
};

export type CreateAudioAttachmentInput = {
  entryId: number;
  name: string;
  uri: string;
  mimeType: string | null;
};

const toAlbum = (row: AlbumRow): Album => ({
  id: row.id,
  title: row.title,
  color: row.color,
  createdAt: row.created_at,
});

const toEntryListItem = (row: EntryRow): EntryListItem => ({
  id: row.id,
  albumId: row.album_id,
  imageUri: row.image_uri,
  title: row.title,
  body: row.body,
  status: row.status,
  eventAt: row.event_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  albumTitle: row.album_title,
  albumColor: row.album_color,
  audioCount: row.audio_count,
});

const toAttachment = (row: AttachmentRow): AudioAttachment => ({
  id: row.id,
  entryId: row.entry_id,
  name: row.name,
  uri: row.uri,
  mimeType: row.mime_type,
  createdAt: row.created_at,
});

export async function initDatabase(): Promise<SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DATABASE_NAME);

  await db.execAsync(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS albums (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL UNIQUE,
      color TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      album_id INTEGER NOT NULL,
      image_uri TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('draft', 'published')) DEFAULT 'draft',
      event_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (album_id) REFERENCES albums (id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_id INTEGER NOT NULL,
      type TEXT NOT NULL CHECK (type = 'audio'),
      name TEXT NOT NULL,
      uri TEXT NOT NULL,
      mime_type TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (entry_id) REFERENCES entries (id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_entries_album_id ON entries (album_id);
    CREATE INDEX IF NOT EXISTS idx_entries_status ON entries (status);
    CREATE INDEX IF NOT EXISTS idx_attachments_entry_id ON attachments (entry_id);
  `);

  const existing = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) AS count FROM albums',
  );

  if (!existing?.count) {
    await db.runAsync(
      'INSERT INTO albums (title, color, created_at) VALUES (?, ?, ?)',
      DEFAULT_ALBUM_TITLE,
      DEFAULT_ALBUM_COLOR,
      new Date().toISOString(),
    );
  }

  return db;
}

export async function getAlbums(db: SQLiteDatabase): Promise<Album[]> {
  const rows = await db.getAllAsync<AlbumRow>(
    'SELECT id, title, color, created_at FROM albums ORDER BY created_at ASC',
  );
  return rows.map(toAlbum);
}

export async function createAlbum(
  db: SQLiteDatabase,
  title: string,
  color: string,
): Promise<Album> {
  const createdAt = new Date().toISOString();
  const result = await db.runAsync(
    'INSERT INTO albums (title, color, created_at) VALUES (?, ?, ?)',
    title.trim(),
    color,
    createdAt,
  );

  return {
    id: result.lastInsertRowId,
    title: title.trim(),
    color,
    createdAt,
  };
}

export async function getEntries(
  db: SQLiteDatabase,
  albumId: number | null,
): Promise<EntryListItem[]> {
  const albumFilter = albumId ? 'WHERE e.album_id = ?' : '';
  const params = albumId ? [albumId] : [];

  const rows = await db.getAllAsync<EntryRow>(
    `
      SELECT
        e.id,
        e.album_id,
        e.image_uri,
        e.title,
        e.body,
        e.status,
        e.event_at,
        e.created_at,
        e.updated_at,
        a.title AS album_title,
        a.color AS album_color,
        (
          SELECT COUNT(*)
          FROM attachments att
          WHERE att.entry_id = e.id
        ) AS audio_count
      FROM entries e
      INNER JOIN albums a ON a.id = e.album_id
      ${albumFilter}
      ORDER BY e.event_at DESC, e.created_at DESC
    `,
    params,
  );

  return rows.map(toEntryListItem);
}

export async function createEntry(
  db: SQLiteDatabase,
  input: CreateEntryInput,
): Promise<number> {
  const now = new Date().toISOString();
  const result = await db.runAsync(
    `
      INSERT INTO entries (
        album_id,
        image_uri,
        title,
        body,
        status,
        event_at,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    input.albumId,
    input.imageUri,
    input.title?.trim() ?? '',
    input.body ?? '',
    input.status ?? 'draft',
    input.eventAt ?? now,
    now,
    now,
  );

  return result.lastInsertRowId;
}

export async function getEntryDetail(
  db: SQLiteDatabase,
  entryId: number,
): Promise<EntryDetail | null> {
  const entryRow = await db.getFirstAsync<EntryRow>(
    `
      SELECT
        e.id,
        e.album_id,
        e.image_uri,
        e.title,
        e.body,
        e.status,
        e.event_at,
        e.created_at,
        e.updated_at,
        a.title AS album_title,
        a.color AS album_color,
        (
          SELECT COUNT(*)
          FROM attachments att
          WHERE att.entry_id = e.id
        ) AS audio_count
      FROM entries e
      INNER JOIN albums a ON a.id = e.album_id
      WHERE e.id = ?
    `,
    entryId,
  );

  if (!entryRow) {
    return null;
  }

  const attachments = await getAudioAttachments(db, entryId);

  return {
    entry: toEntryListItem(entryRow),
    attachments,
  };
}

export async function updateEntry(
  db: SQLiteDatabase,
  entryId: number,
  input: UpdateEntryInput,
): Promise<void> {
  await db.runAsync(
    `
      UPDATE entries
      SET
        album_id = ?,
        title = ?,
        body = ?,
        status = ?,
        event_at = ?,
        updated_at = ?
      WHERE id = ?
    `,
    input.albumId,
    input.title.trim(),
    input.body,
    input.status,
    input.eventAt,
    new Date().toISOString(),
    entryId,
  );
}

export async function deleteEntry(
  db: SQLiteDatabase,
  entryId: number,
): Promise<void> {
  await db.runAsync('DELETE FROM entries WHERE id = ?', entryId);
}

export async function getAudioAttachments(
  db: SQLiteDatabase,
  entryId: number,
): Promise<AudioAttachment[]> {
  const rows = await db.getAllAsync<AttachmentRow>(
    `
      SELECT id, entry_id, name, uri, mime_type, created_at
      FROM attachments
      WHERE entry_id = ?
      ORDER BY created_at ASC
    `,
    entryId,
  );

  return rows.map(toAttachment);
}

export async function addAudioAttachment(
  db: SQLiteDatabase,
  input: CreateAudioAttachmentInput,
): Promise<AudioAttachment> {
  const createdAt = new Date().toISOString();
  const result = await db.runAsync(
    `
      INSERT INTO attachments (entry_id, type, name, uri, mime_type, created_at)
      VALUES (?, 'audio', ?, ?, ?, ?)
    `,
    input.entryId,
    input.name,
    input.uri,
    input.mimeType,
    createdAt,
  );

  return {
    id: result.lastInsertRowId,
    entryId: input.entryId,
    name: input.name,
    uri: input.uri,
    mimeType: input.mimeType,
    createdAt,
  };
}

export async function removeAttachment(
  db: SQLiteDatabase,
  attachmentId: number,
): Promise<void> {
  await db.runAsync('DELETE FROM attachments WHERE id = ?', attachmentId);
}
