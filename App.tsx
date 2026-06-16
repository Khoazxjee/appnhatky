import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import type { CameraType, FlashMode } from 'expo-camera';
import * as DocumentPicker from 'expo-document-picker';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import {
  addAudioAttachment,
  createAlbum,
  createEntry,
  deleteEntry,
  getAlbums,
  getEntries,
  getEntryDetail,
  initDatabase,
  removeAttachment,
  updateEntry,
} from './src/database';
import {
  deleteStoredFile,
  ensureAppStorage,
  persistAudio,
  persistPhoto,
  savePhotoToLibrary,
} from './src/storage';
import type {
  Album,
  AudioAttachment,
  EntryDetail,
  EntryListItem,
  EntryStatus,
} from './src/types';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

type EditorForm = {
  albumId: number;
  title: string;
  body: string;
  status: EntryStatus;
  eventAt: string;
};

const albumPalette = ['#2f7d6f', '#9b4f5f', '#476a9a', '#8c6f2f', '#5d5a75'];

const formatDate = (isoDate: string): string =>
  new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(isoDate));

const makeDraftTitle = (): string =>
  `Kỷ niệm ${new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date())}`;

const getStatusLabel = (status: EntryStatus): string =>
  status === 'published' ? 'Đã viết' : 'Nháp';

export default function App() {
  const [db, setDb] = useState<SQLiteDatabase | null>(null);
  const [booting, setBooting] = useState(true);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [entries, setEntries] = useState<EntryListItem[]>([]);
  const [selectedAlbumId, setSelectedAlbumId] = useState<number | null>(null);
  const [newAlbumTitle, setNewAlbumTitle] = useState('');
  const [cameraVisible, setCameraVisible] = useState(false);
  const [editorVisible, setEditorVisible] = useState(false);
  const [entryDetail, setEntryDetail] = useState<EntryDetail | null>(null);
  const [savingImage, setSavingImage] = useState(false);
  const [form, setForm] = useState<EditorForm>({
    albumId: 0,
    title: '',
    body: '',
    status: 'draft',
    eventAt: new Date().toISOString(),
  });
  const [busy, setBusy] = useState(false);

  const activeAlbumId = selectedAlbumId ?? albums[0]?.id ?? null;

  const refreshData = useCallback(
    async (
      database: SQLiteDatabase | null = db,
      albumId: number | null = selectedAlbumId,
    ) => {
      if (!database) {
        return;
      }

      const [nextAlbums, nextEntries] = await Promise.all([
        getAlbums(database),
        getEntries(database, albumId),
      ]);

      setAlbums(nextAlbums);
      setEntries(nextEntries);
    },
    [db, selectedAlbumId],
  );

  useEffect(() => {
    let mounted = true;

    const boot = async () => {
      try {
        const database = await initDatabase();
        await ensureAppStorage();
        const [initialAlbums, initialEntries] = await Promise.all([
          getAlbums(database),
          getEntries(database, null),
        ]);

        if (!mounted) {
          return;
        }

        setDb(database);
        setAlbums(initialAlbums);
        setEntries(initialEntries);
      } catch (error) {
        Alert.alert('Không mở được dữ liệu', String(error));
      } finally {
        if (mounted) {
          setBooting(false);
        }
      }
    };

    void boot();

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (db) {
      void refreshData(db, selectedAlbumId);
    }
  }, [db, refreshData, selectedAlbumId]);

  const openEditor = useCallback(
    async (entryId: number) => {
      if (!db) {
        return;
      }

      const detail = await getEntryDetail(db, entryId);

      if (!detail) {
        Alert.alert('Không tìm thấy mục nhật ký');
        return;
      }

      setEntryDetail(detail);
      setForm({
        albumId: detail.entry.albumId,
        title: detail.entry.title,
        body: detail.entry.body,
        status: detail.entry.status,
        eventAt: detail.entry.eventAt,
      });
      setEditorVisible(true);
    },
    [db],
  );

  const handleCreateAlbum = async () => {
    const title = newAlbumTitle.trim();

    if (!db || !title) {
      return;
    }

    try {
      const color = albumPalette[albums.length % albumPalette.length];
      const album = await createAlbum(db, title, color);
      setNewAlbumTitle('');
      setSelectedAlbumId(album.id);
      await refreshData(db, album.id);
    } catch (error) {
      Alert.alert('Không tạo được album', 'Tên album có thể đã tồn tại.');
    }
  };

  const handleCapturedPhoto = async (photoUri: string) => {
    if (!db || !activeAlbumId) {
      return;
    }

    try {
      const entryId = await createEntry(db, {
        albumId: activeAlbumId,
        imageUri: photoUri,
        title: makeDraftTitle(),
        status: 'draft',
      });

      setCameraVisible(false);
      await refreshData(db, selectedAlbumId);
      await openEditor(entryId);
    } catch (error) {
      Alert.alert('Không lưu được ảnh', String(error));
    }
  };

  const saveEntry = async (nextStatus: EntryStatus, closeAfterSave: boolean) => {
    if (!db || !entryDetail) {
      return;
    }

    setBusy(true);

    try {
      await updateEntry(db, entryDetail.entry.id, {
        albumId: form.albumId,
        title: form.title,
        body: form.body,
        status: nextStatus,
        eventAt: form.eventAt,
      });

      await refreshData(db, selectedAlbumId);

      if (closeAfterSave) {
        setEditorVisible(false);
        setEntryDetail(null);
      } else {
        await openEditor(entryDetail.entry.id);
      }
    } catch (error) {
      Alert.alert('Không lưu được nhật ký', String(error));
    } finally {
      setBusy(false);
    }
  };

  const handlePickAudio = async () => {
    if (!db || !entryDetail) {
      return;
    }

    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'audio/*',
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets?.[0]) {
        return;
      }

      const asset = result.assets[0];
      const storedAudio = await persistAudio(asset.uri, asset.name);
      const attachment = await addAudioAttachment(db, {
        entryId: entryDetail.entry.id,
        name: storedAudio.name,
        uri: storedAudio.uri,
        mimeType: asset.mimeType ?? null,
      });

      setEntryDetail({
        ...entryDetail,
        entry: {
          ...entryDetail.entry,
          audioCount: entryDetail.entry.audioCount + 1,
        },
        attachments: [...entryDetail.attachments, attachment],
      });
      await refreshData(db, selectedAlbumId);
    } catch (error) {
      Alert.alert('Không thêm được nhạc', String(error));
    }
  };

  const handleRemoveAudio = async (attachment: AudioAttachment) => {
    if (!db || !entryDetail) {
      return;
    }

    try {
      await removeAttachment(db, attachment.id);
      await deleteStoredFile(attachment.uri);

      setEntryDetail({
        ...entryDetail,
        entry: {
          ...entryDetail.entry,
          audioCount: Math.max(0, entryDetail.entry.audioCount - 1),
        },
        attachments: entryDetail.attachments.filter((item) => item.id !== attachment.id),
      });
      await refreshData(db, selectedAlbumId);
    } catch (error) {
      Alert.alert('Không xóa được nhạc', String(error));
    }
  };

  const handleDeleteEntry = async () => {
    if (!db || !entryDetail) {
      return;
    }

    Alert.alert('Xóa mục này?', 'Ảnh, nội dung và nhạc đính kèm sẽ bị xóa.', [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Xóa',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteEntry(db, entryDetail.entry.id);
              await Promise.all([
                deleteStoredFile(entryDetail.entry.imageUri),
                ...entryDetail.attachments.map((attachment) =>
                  deleteStoredFile(attachment.uri),
                ),
              ]);
              setEditorVisible(false);
              setEntryDetail(null);
              await refreshData(db, selectedAlbumId);
            } catch (error) {
              Alert.alert('Không xóa được mục này', String(error));
            }
          })();
        },
      },
    ]);
  };

  const handleSaveImage = async () => {
    if (!entryDetail || savingImage) {
      return;
    }

    setSavingImage(true);

    try {
      await savePhotoToLibrary(entryDetail.entry.imageUri);
      Alert.alert('Đã lưu ảnh', 'Ảnh đã được lưu vào thư viện ảnh của máy.');
    } catch (error) {
      Alert.alert('Không lưu được ảnh', String(error));
    } finally {
      setSavingImage(false);
    }
  };

  const stats = useMemo(() => {
    const drafts = entries.filter((entry) => entry.status === 'draft').length;
    const published = entries.length - drafts;
    return { drafts, published };
  }, [entries]);

  if (booting) {
    return (
      <SafeAreaView style={styles.centered}>
        <StatusBar style="dark" />
        <ActivityIndicator color="#2f7d6f" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.app}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.kicker}>Album cá nhân</Text>
          <Text style={styles.title}>Nhật ký ảnh</Text>
          <Text style={styles.subtitle}>Hôm nay có gì đáng nhớ?</Text>
        </View>
        <Pressable
          accessibilityLabel="Chụp ảnh"
          onPress={() => setCameraVisible(true)}
          style={styles.captureButton}
        >
          <Ionicons color="#fff" name="camera" size={24} />
        </Pressable>
      </View>

      <View style={styles.statsRow}>
        <StatPill icon="image" label={`${entries.length} ảnh`} />
        <StatPill icon="create" label={`${stats.drafts} nháp`} />
        <StatPill icon="checkmark-circle" label={`${stats.published} đã viết`} />
      </View>

      <View style={styles.albumCreator}>
        <TextInput
          onChangeText={setNewAlbumTitle}
          placeholder="Album mới"
          placeholderTextColor="#8b8175"
          returnKeyType="done"
          style={styles.albumInput}
          value={newAlbumTitle}
          onSubmitEditing={handleCreateAlbum}
        />
        <Pressable
          accessibilityLabel="Thêm album"
          onPress={handleCreateAlbum}
          style={styles.iconAction}
        >
          <Ionicons color="#25342f" name="add" size={22} />
        </Pressable>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.albumRail}
      >
        <AlbumChip
          active={selectedAlbumId === null}
          color="#25342f"
          label="Tất cả"
          onPress={() => setSelectedAlbumId(null)}
        />
        {albums.map((album) => (
          <AlbumChip
            key={album.id}
            active={selectedAlbumId === album.id}
            color={album.color}
            label={album.title}
            onPress={() => setSelectedAlbumId(album.id)}
          />
        ))}
      </ScrollView>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Dòng thời gian</Text>
        <Text style={styles.sectionCount}>{entries.length} mục</Text>
      </View>

      <ScrollView contentContainerStyle={styles.entryList}>
        {entries.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons color="#8b8175" name="camera-outline" size={42} />
            <Text style={styles.emptyTitle}>Chưa có ảnh</Text>
            <Text style={styles.emptyText}>Bấm nút camera để lưu khoảnh khắc đầu tiên.</Text>
          </View>
        ) : (
          entries.map((entry) => (
            <EntryCard
              entry={entry}
              key={entry.id}
              onPress={() => void openEditor(entry.id)}
            />
          ))
        )}
      </ScrollView>

      <CameraCaptureModal
        visible={cameraVisible}
        onCaptured={handleCapturedPhoto}
        onClose={() => setCameraVisible(false)}
      />

      <EntryEditorModal
        albums={albums}
        busy={busy}
        detail={entryDetail}
        form={form}
        savingImage={savingImage}
        visible={editorVisible}
        onChangeForm={(patch) => setForm((current) => ({ ...current, ...patch }))}
        onClose={() => {
          setEditorVisible(false);
          setEntryDetail(null);
        }}
        onDelete={handleDeleteEntry}
        onPickAudio={handlePickAudio}
        onPublish={() => void saveEntry('published', true)}
        onRemoveAudio={(attachment) => void handleRemoveAudio(attachment)}
        onSaveImage={() => void handleSaveImage()}
        onSaveDraft={() => void saveEntry('draft', true)}
      />
    </SafeAreaView>
  );
}

type CameraCaptureModalProps = {
  visible: boolean;
  onClose: () => void;
  onCaptured: (photoUri: string) => Promise<void>;
};

function CameraCaptureModal({ visible, onClose, onCaptured }: CameraCaptureModalProps) {
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [cameraReady, setCameraReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [permissionRequested, setPermissionRequested] = useState(false);

  useEffect(() => {
    if (!visible) {
      setCameraReady(false);
      setPermissionRequested(false);
      return;
    }

    if (!permission?.granted && !permissionRequested) {
      setPermissionRequested(true);
      void requestPermission();
    }
  }, [permission?.granted, permissionRequested, requestPermission, visible]);

  const takePhoto = async () => {
    if (!cameraRef.current || !cameraReady || capturing) {
      return;
    }

    setCapturing(true);

    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.9,
        exif: false,
      });

      if (photo?.uri) {
        const persistedUri = await persistPhoto(photo.uri);
        await onCaptured(persistedUri);
      }
    } catch (error) {
      Alert.alert('Không chụp được ảnh', String(error));
    } finally {
      setCapturing(false);
    }
  };

  return (
    <Modal animationType="slide" visible={visible}>
      <View style={styles.cameraShell}>
        {permission?.granted ? (
          <CameraView
            ref={cameraRef}
            animateShutter
            facing={facing}
            flash={flash}
            mode="picture"
            onCameraReady={() => setCameraReady(true)}
            style={styles.cameraView}
          />
        ) : (
          <View style={styles.permissionState}>
            <Ionicons color="#fff" name="camera-outline" size={44} />
            <Text style={styles.permissionTitle}>Cần quyền camera</Text>
            <Pressable onPress={() => void requestPermission()} style={styles.permissionButton}>
              <Text style={styles.permissionButtonText}>Cho phép</Text>
            </Pressable>
          </View>
        )}

        <View style={styles.cameraTopBar}>
          <IconButton icon="close" label="Đóng" onPress={onClose} tone="dark" />
          <View style={styles.cameraTopActions}>
            <IconButton
              icon={flash === 'off' ? 'flash-off' : 'flash'}
              label="Flash"
              onPress={() => setFlash((current) => (current === 'off' ? 'auto' : 'off'))}
              tone="dark"
            />
            <IconButton
              icon="camera-reverse"
              label="Đổi camera"
              onPress={() =>
                setFacing((current) => (current === 'back' ? 'front' : 'back'))
              }
              tone="dark"
            />
          </View>
        </View>

        <View style={styles.cameraBottomBar}>
          <Pressable
            accessibilityLabel="Chụp"
            disabled={!cameraReady || capturing}
            onPress={takePhoto}
            style={[
              styles.shutterOuter,
              (!cameraReady || capturing) && styles.disabledControl,
            ]}
          >
            <View style={styles.shutterInner}>
              {capturing ? <ActivityIndicator color="#25342f" /> : null}
            </View>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

type EntryEditorModalProps = {
  albums: Album[];
  busy: boolean;
  detail: EntryDetail | null;
  form: EditorForm;
  savingImage: boolean;
  visible: boolean;
  onChangeForm: (patch: Partial<EditorForm>) => void;
  onClose: () => void;
  onDelete: () => void;
  onPickAudio: () => void;
  onPublish: () => void;
  onRemoveAudio: (attachment: AudioAttachment) => void;
  onSaveImage: () => void;
  onSaveDraft: () => void;
};

function EntryEditorModal({
  albums,
  busy,
  detail,
  form,
  savingImage,
  visible,
  onChangeForm,
  onClose,
  onDelete,
  onPickAudio,
  onPublish,
  onRemoveAudio,
  onSaveImage,
  onSaveDraft,
}: EntryEditorModalProps) {
  if (!detail) {
    return null;
  }

  return (
    <Modal animationType="slide" visible={visible}>
      <SafeAreaView style={styles.editorShell}>
        <KeyboardAvoidingView
          behavior={Platform.select({ ios: 'padding', android: undefined })}
          style={styles.editorKeyboard}
        >
          <View style={styles.editorHeader}>
            <IconButton icon="chevron-down" label="Đóng" onPress={onClose} />
            <View style={styles.editorTitleBlock}>
              <Text style={styles.editorTitle}>{form.title || 'Khoảnh khắc mới'}</Text>
              <Text style={styles.editorStatus}>{getStatusLabel(form.status)}</Text>
            </View>
            <View style={styles.editorHeaderActions}>
              <IconButton
                disabled={savingImage}
                icon={savingImage ? 'hourglass-outline' : 'download-outline'}
                label="Lưu ảnh"
                onPress={onSaveImage}
              />
              <IconButton icon="trash" label="Xóa" onPress={onDelete} />
            </View>
          </View>

          <ScrollView contentContainerStyle={styles.editorContent}>
            <View style={styles.editorImageFrame}>
              <Image source={{ uri: detail.entry.imageUri }} style={styles.editorImage} />
            </View>
            <View style={styles.editorQuickActions}>
              <Pressable
                disabled={savingImage}
                onPress={onSaveImage}
                style={[styles.downloadButton, savingImage && styles.disabledControl]}
              >
                <Ionicons color="#ffffff" name="download-outline" size={18} />
                <Text style={styles.downloadButtonText}>
                  {savingImage ? 'Đang lưu' : 'Lưu ảnh'}
                </Text>
              </Pressable>
              <View style={styles.metaLineCompact}>
                <Ionicons color="#546a63" name="time-outline" size={17} />
                <Text style={styles.metaText}>{formatDate(form.eventAt)}</Text>
              </View>
            </View>
            <Text style={styles.fieldLabel}>Album</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.editorAlbumRail}
            >
              {albums.map((album) => (
                <AlbumChip
                  key={album.id}
                  active={form.albumId === album.id}
                  color={album.color}
                  label={album.title}
                  onPress={() => onChangeForm({ albumId: album.id })}
                />
              ))}
            </ScrollView>

            <Text style={styles.fieldLabel}>Sự kiện</Text>
            <TextInput
              onChangeText={(title) => onChangeForm({ title })}
              placeholder="Tên sự kiện"
              placeholderTextColor="#8b8175"
              style={styles.titleInput}
              value={form.title}
            />

            <Text style={styles.fieldLabel}>Nhật ký</Text>
            <TextInput
              multiline
              onChangeText={(body) => onChangeForm({ body })}
              placeholder="Viết lại cảm xúc, địa điểm, người đi cùng..."
              placeholderTextColor="#8b8175"
              style={styles.bodyInput}
              textAlignVertical="top"
              value={form.body}
            />

            <View style={styles.audioHeader}>
              <Text style={styles.fieldLabel}>Nhạc đính kèm</Text>
              <Pressable onPress={onPickAudio} style={styles.audioAddButton}>
                <Ionicons color="#25342f" name="musical-notes" size={18} />
                <Text style={styles.audioAddText}>Thêm</Text>
              </Pressable>
            </View>

            {detail.attachments.length === 0 ? (
              <Text style={styles.audioEmpty}>Chưa có bài nhạc.</Text>
            ) : (
              detail.attachments.map((attachment) => (
                <View key={attachment.id} style={styles.audioRow}>
                  <Ionicons color="#2f7d6f" name="musical-note" size={20} />
                  <Text numberOfLines={1} style={styles.audioName}>
                    {attachment.name}
                  </Text>
                  <Pressable
                    accessibilityLabel="Gỡ nhạc"
                    onPress={() => onRemoveAudio(attachment)}
                    style={styles.smallIconButton}
                  >
                    <Ionicons color="#8d3f3f" name="close" size={18} />
                  </Pressable>
                </View>
              ))
            )}
          </ScrollView>

          <View style={styles.editorActions}>
            <Pressable
              disabled={busy}
              onPress={onSaveDraft}
              style={[styles.secondaryButton, busy && styles.disabledControl]}
            >
              <Ionicons color="#25342f" name="bookmark-outline" size={18} />
              <Text style={styles.secondaryButtonText}>Để lát viết</Text>
            </Pressable>
            <Pressable
              disabled={busy}
              onPress={onPublish}
              style={[styles.primaryButton, busy && styles.disabledControl]}
            >
              {busy ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Ionicons color="#fff" name="checkmark" size={20} />
              )}
              <Text style={styles.primaryButtonText}>Hoàn tất</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

type EntryCardProps = {
  entry: EntryListItem;
  onPress: () => void;
};

function EntryCard({ entry, onPress }: EntryCardProps) {
  return (
    <Pressable onPress={onPress} style={styles.entryCard}>
      <View style={styles.entryImageWrap}>
        <Image source={{ uri: entry.imageUri }} style={styles.entryImage} />
        <View style={[styles.statusPill, entry.status === 'published' && styles.donePill]}>
          <Text
            style={[
              styles.statusText,
              entry.status === 'published' && styles.doneStatusText,
            ]}
          >
            {getStatusLabel(entry.status)}
          </Text>
        </View>
      </View>
      <View style={styles.entryContent}>
        <View style={styles.entryTopLine}>
          <View style={styles.albumLabel}>
            <View style={[styles.albumDot, { backgroundColor: entry.albumColor }]} />
            <Text numberOfLines={1} style={styles.entryMetaText}>
              {entry.albumTitle}
            </Text>
          </View>
          {entry.audioCount > 0 ? (
            <View style={styles.audioCount}>
              <Ionicons color="#546a63" name="musical-note" size={14} />
              <Text style={styles.entryMetaText}>{entry.audioCount}</Text>
            </View>
          ) : null}
        </View>
        <Text numberOfLines={2} style={styles.entryTitle}>
          {entry.title || 'Chưa đặt tên'}
        </Text>
        <Text numberOfLines={2} style={styles.entryBody}>
          {entry.body || 'Lưu nhanh, viết lại sau.'}
        </Text>
        <View style={styles.entryMeta}>
          <Text style={styles.entryMetaText}>{formatDate(entry.eventAt)}</Text>
        </View>
      </View>
    </Pressable>
  );
}

type AlbumChipProps = {
  active: boolean;
  color: string;
  label: string;
  onPress: () => void;
};

function AlbumChip({ active, color, label, onPress }: AlbumChipProps) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.albumChip, active && styles.albumChipActive]}
    >
      <View style={[styles.albumChipDot, { backgroundColor: color }]} />
      <Text
        numberOfLines={1}
        style={[styles.albumChipText, active && styles.albumChipTextActive]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

type StatPillProps = {
  icon: IconName;
  label: string;
};

function StatPill({ icon, label }: StatPillProps) {
  return (
    <View style={styles.statPill}>
      <Ionicons color="#5f6f69" name={icon} size={16} />
      <Text style={styles.statText}>{label}</Text>
    </View>
  );
}

type IconButtonProps = {
  disabled?: boolean;
  icon: IconName;
  label: string;
  onPress: () => void;
  tone?: 'light' | 'dark';
};

function IconButton({
  disabled = false,
  icon,
  label,
  onPress,
  tone = 'light',
}: IconButtonProps) {
  const dark = tone === 'dark';

  return (
    <Pressable
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.iconButton,
        dark && styles.iconButtonDark,
        disabled && styles.disabledControl,
      ]}
    >
      <Ionicons color={dark ? '#fff' : '#25342f'} name={icon} size={22} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  app: {
    backgroundColor: '#eef4ef',
    flex: 1,
  },
  centered: {
    alignItems: 'center',
    backgroundColor: '#eef4ef',
    flex: 1,
    justifyContent: 'center',
  },
  header: {
    alignItems: 'center',
    backgroundColor: '#203630',
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginHorizontal: 12,
    marginTop: 10,
    padding: 18,
  },
  headerText: {
    flex: 1,
    paddingRight: 14,
  },
  kicker: {
    color: '#a7d6c6',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0,
    textTransform: 'uppercase',
  },
  title: {
    color: '#ffffff',
    fontSize: 31,
    fontWeight: '900',
    letterSpacing: 0,
    marginTop: 2,
  },
  subtitle: {
    color: '#d7e8e1',
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
    marginTop: 4,
  },
  captureButton: {
    alignItems: 'center',
    backgroundColor: '#d95f4b',
    borderRadius: 30,
    height: 60,
    justifyContent: 'center',
    width: 60,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 18,
    paddingTop: 16,
  },
  statPill: {
    alignItems: 'center',
    backgroundColor: '#fffdf7',
    borderColor: '#dbe7df',
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  statText: {
    color: '#546a63',
    fontSize: 13,
    fontWeight: '800',
  },
  albumCreator: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  albumInput: {
    backgroundColor: '#fffdf7',
    borderColor: '#dbe7df',
    borderRadius: 8,
    borderWidth: 1,
    color: '#203630',
    flex: 1,
    fontSize: 15,
    minHeight: 46,
    paddingHorizontal: 13,
  },
  iconAction: {
    alignItems: 'center',
    backgroundColor: '#cfe5dc',
    borderRadius: 8,
    height: 46,
    justifyContent: 'center',
    width: 46,
  },
  albumRail: {
    flexGrow: 0,
    paddingLeft: 18,
    paddingTop: 14,
  },
  albumChip: {
    alignItems: 'center',
    backgroundColor: '#fffdf7',
    borderColor: '#dbe7df',
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 7,
    marginRight: 8,
    maxWidth: 190,
    minHeight: 38,
    paddingHorizontal: 12,
  },
  albumChipActive: {
    backgroundColor: '#203630',
    borderColor: '#203630',
  },
  albumChipDot: {
    borderRadius: 5,
    height: 10,
    width: 10,
  },
  albumChipText: {
    color: '#546a63',
    fontSize: 14,
    fontWeight: '800',
  },
  albumChipTextActive: {
    color: '#ffffff',
  },
  sectionHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 18,
  },
  sectionTitle: {
    color: '#203630',
    fontSize: 19,
    fontWeight: '900',
  },
  sectionCount: {
    color: '#6f817b',
    fontSize: 13,
    fontWeight: '800',
  },
  entryList: {
    gap: 14,
    padding: 18,
    paddingBottom: 34,
  },
  emptyState: {
    alignItems: 'center',
    backgroundColor: '#fffdf7',
    borderColor: '#dbe7df',
    borderRadius: 8,
    borderStyle: 'dashed',
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 280,
    padding: 24,
  },
  emptyTitle: {
    color: '#203630',
    fontSize: 20,
    fontWeight: '900',
    marginTop: 12,
  },
  emptyText: {
    color: '#6f817b',
    fontSize: 14,
    lineHeight: 20,
    marginTop: 6,
    textAlign: 'center',
  },
  entryCard: {
    backgroundColor: '#fffdf7',
    borderColor: '#dbe7df',
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#203630',
    shadowOffset: { height: 8, width: 0 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
  },
  entryImageWrap: {
    backgroundColor: '#dce8e1',
    position: 'relative',
  },
  entryImage: {
    aspectRatio: 16 / 10,
    backgroundColor: '#dce8e1',
    width: '100%',
  },
  entryContent: {
    padding: 14,
  },
  entryTopLine: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  albumLabel: {
    alignItems: 'center',
    flexDirection: 'row',
    flex: 1,
    gap: 7,
    paddingRight: 8,
  },
  statusPill: {
    backgroundColor: '#fff7d6',
    borderRadius: 6,
    left: 12,
    paddingHorizontal: 9,
    paddingVertical: 5,
    position: 'absolute',
    top: 12,
  },
  donePill: {
    backgroundColor: '#dcf3e6',
  },
  statusText: {
    color: '#9b6b13',
    fontSize: 12,
    fontWeight: '900',
  },
  doneStatusText: {
    color: '#2f7d6f',
  },
  albumDot: {
    borderRadius: 6,
    height: 12,
    width: 12,
  },
  entryTitle: {
    color: '#203630',
    fontSize: 19,
    fontWeight: '900',
    marginTop: 10,
  },
  entryBody: {
    color: '#61746d',
    fontSize: 14,
    lineHeight: 20,
    marginTop: 5,
  },
  entryMeta: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  entryMetaText: {
    color: '#546a63',
    fontSize: 12,
    fontWeight: '800',
  },
  audioCount: {
    alignItems: 'center',
    backgroundColor: '#edf5f1',
    borderRadius: 8,
    flexDirection: 'row',
    gap: 2,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  cameraShell: {
    backgroundColor: '#0f1513',
    flex: 1,
  },
  cameraView: {
    flex: 1,
  },
  cameraTopBar: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    left: 0,
    paddingHorizontal: 20,
    paddingTop: 58,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  cameraTopActions: {
    flexDirection: 'row',
    gap: 10,
  },
  cameraBottomBar: {
    alignItems: 'center',
    bottom: 0,
    left: 0,
    paddingBottom: 42,
    position: 'absolute',
    right: 0,
  },
  shutterOuter: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.34)',
    borderRadius: 44,
    height: 88,
    justifyContent: 'center',
    width: 88,
  },
  shutterInner: {
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 32,
    height: 64,
    justifyContent: 'center',
    width: 64,
  },
  permissionState: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  permissionTitle: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '900',
    marginTop: 12,
  },
  permissionButton: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    marginTop: 18,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  permissionButtonText: {
    color: '#203630',
    fontSize: 15,
    fontWeight: '900',
  },
  iconButton: {
    alignItems: 'center',
    backgroundColor: '#dbeadf',
    borderRadius: 8,
    height: 42,
    justifyContent: 'center',
    width: 42,
  },
  iconButtonDark: {
    backgroundColor: 'rgba(15, 21, 19, 0.58)',
  },
  disabledControl: {
    opacity: 0.54,
  },
  editorShell: {
    backgroundColor: '#eef4ef',
    flex: 1,
  },
  editorKeyboard: {
    flex: 1,
  },
  editorHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  editorTitleBlock: {
    flex: 1,
  },
  editorTitle: {
    color: '#203630',
    fontSize: 16,
    fontWeight: '900',
  },
  editorStatus: {
    color: '#6f817b',
    fontSize: 12,
    fontWeight: '800',
    marginTop: 2,
  },
  editorHeaderActions: {
    flexDirection: 'row',
    gap: 8,
  },
  editorContent: {
    padding: 18,
    paddingBottom: 130,
  },
  editorImageFrame: {
    backgroundColor: '#fffdf7',
    borderColor: '#dbe7df',
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
    padding: 4,
  },
  editorImage: {
    aspectRatio: 4 / 3,
    backgroundColor: '#dce8e1',
    borderRadius: 6,
    width: '100%',
  },
  editorQuickActions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'space-between',
    marginTop: 12,
  },
  downloadButton: {
    alignItems: 'center',
    backgroundColor: '#d95f4b',
    borderRadius: 8,
    flexDirection: 'row',
    gap: 7,
    minHeight: 42,
    paddingHorizontal: 13,
  },
  downloadButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '900',
  },
  fieldLabel: {
    color: '#203630',
    fontSize: 14,
    fontWeight: '900',
    marginTop: 18,
  },
  editorAlbumRail: {
    flexGrow: 0,
    marginTop: 10,
  },
  titleInput: {
    backgroundColor: '#fffdf7',
    borderColor: '#dbe7df',
    borderRadius: 8,
    borderWidth: 1,
    color: '#203630',
    fontSize: 18,
    fontWeight: '800',
    marginTop: 8,
    minHeight: 50,
    paddingHorizontal: 12,
  },
  bodyInput: {
    backgroundColor: '#fffdf7',
    borderColor: '#dbe7df',
    borderRadius: 8,
    borderWidth: 1,
    color: '#203630',
    fontSize: 16,
    lineHeight: 23,
    marginTop: 8,
    minHeight: 170,
    padding: 12,
  },
  metaLine: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 7,
    marginTop: 12,
  },
  metaLineCompact: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: 7,
    justifyContent: 'flex-end',
  },
  metaText: {
    color: '#546a63',
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '800',
  },
  audioHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  audioAddButton: {
    alignItems: 'center',
    backgroundColor: '#dbeadf',
    borderRadius: 8,
    flexDirection: 'row',
    gap: 6,
    marginTop: 18,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  audioAddText: {
    color: '#203630',
    fontSize: 14,
    fontWeight: '900',
  },
  audioEmpty: {
    color: '#6f817b',
    fontSize: 14,
    marginTop: 10,
  },
  audioRow: {
    alignItems: 'center',
    backgroundColor: '#fffdf7',
    borderColor: '#dbe7df',
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
    minHeight: 50,
    paddingLeft: 12,
    paddingRight: 6,
  },
  audioName: {
    color: '#203630',
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
  },
  smallIconButton: {
    alignItems: 'center',
    borderRadius: 8,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  editorActions: {
    backgroundColor: '#eef4ef',
    borderColor: '#dbe7df',
    borderTopWidth: 1,
    bottom: 0,
    flexDirection: 'row',
    gap: 10,
    left: 0,
    padding: 16,
    position: 'absolute',
    right: 0,
  },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: '#2f7d6f',
    borderRadius: 8,
    flex: 1,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    minHeight: 52,
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '900',
  },
  secondaryButton: {
    alignItems: 'center',
    backgroundColor: '#dbeadf',
    borderRadius: 8,
    flex: 1,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    minHeight: 52,
  },
  secondaryButtonText: {
    color: '#203630',
    fontSize: 16,
    fontWeight: '900',
  },
});
