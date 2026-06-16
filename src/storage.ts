import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/legacy';

const APP_DIR = 'journal-camera';
const PHOTO_DIR = 'photos';
const AUDIO_DIR = 'audio';

const getDocumentDirectory = (): string => {
  if (!FileSystem.documentDirectory) {
    throw new Error('Document directory is not available on this platform.');
  }

  return FileSystem.documentDirectory;
};

const ensureDirectory = async (uri: string): Promise<void> => {
  const info = await FileSystem.getInfoAsync(uri);

  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(uri, { intermediates: true });
  }
};

const getExtension = (uri: string, fallback: string): string => {
  const cleanUri = uri.split('?')[0] ?? uri;
  const lastSegment = cleanUri.split('/').pop() ?? '';
  const extension = lastSegment.includes('.')
    ? lastSegment.split('.').pop()
    : undefined;

  return extension ? extension.toLowerCase() : fallback;
};

const sanitizeFileName = (name: string): string =>
  name
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .replace(/-+/g, '-')
    .slice(0, 80);

export async function ensureAppStorage(): Promise<void> {
  const root = `${getDocumentDirectory()}${APP_DIR}/`;
  await ensureDirectory(root);
  await ensureDirectory(`${root}${PHOTO_DIR}/`);
  await ensureDirectory(`${root}${AUDIO_DIR}/`);
}

export async function persistPhoto(sourceUri: string): Promise<string> {
  await ensureAppStorage();

  const extension = getExtension(sourceUri, 'jpg');
  const destination = `${getDocumentDirectory()}${APP_DIR}/${PHOTO_DIR}/${Date.now()}.${extension}`;

  await FileSystem.copyAsync({
    from: sourceUri,
    to: destination,
  });

  return destination;
}

export async function persistAudio(
  sourceUri: string,
  originalName: string,
): Promise<{ uri: string; name: string }> {
  await ensureAppStorage();

  const cleanName = sanitizeFileName(originalName) || `audio-${Date.now()}`;
  const extension = getExtension(cleanName, 'mp3');
  const baseName = cleanName.endsWith(`.${extension}`)
    ? cleanName.slice(0, -(extension.length + 1))
    : cleanName;
  const storedName = `${baseName}-${Date.now()}.${extension}`;
  const destination = `${getDocumentDirectory()}${APP_DIR}/${AUDIO_DIR}/${storedName}`;

  await FileSystem.copyAsync({
    from: sourceUri,
    to: destination,
  });

  return {
    uri: destination,
    name: originalName.trim() || storedName,
  };
}

export async function deleteStoredFile(uri: string): Promise<void> {
  const info = await FileSystem.getInfoAsync(uri);

  if (info.exists) {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  }
}

export async function savePhotoToLibrary(uri: string): Promise<void> {
  const permission = await MediaLibrary.requestPermissionsAsync(true, ['photo']);

  if (!permission.granted) {
    throw new Error('Permission to save photos was not granted.');
  }

  await MediaLibrary.saveToLibraryAsync(uri);
}
