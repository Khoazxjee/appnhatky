export type EntryStatus = 'draft' | 'published';

export type Album = {
  id: number;
  title: string;
  color: string;
  createdAt: string;
};

export type JournalEntry = {
  id: number;
  albumId: number;
  imageUri: string;
  title: string;
  body: string;
  status: EntryStatus;
  eventAt: string;
  createdAt: string;
  updatedAt: string;
};

export type EntryListItem = JournalEntry & {
  albumTitle: string;
  albumColor: string;
  audioCount: number;
};

export type AudioAttachment = {
  id: number;
  entryId: number;
  name: string;
  uri: string;
  mimeType: string | null;
  createdAt: string;
};

export type EntryDetail = {
  entry: EntryListItem;
  attachments: AudioAttachment[];
};
