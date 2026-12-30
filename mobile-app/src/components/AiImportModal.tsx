import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  FileJson,
  ImagePlus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react-native';
import {
  DEFAULT_VISION_IMPORT_CONFIG,
  VISION_PROVIDER_PRESETS,
  buildMatchFromImportDraft,
  isLikelyOverseasVisionEndpoint,
  localizeRoleName,
  type ImportDraftIssue,
  type Match,
  type ResolvedImportScriptSource,
  type SavedCustomScript,
  type VisionImportConfig,
  type VisionProviderPresetId,
} from '../core/sharedEngine';
import {
  MobileVisionError,
  extractReplayFromImages,
  loadMobileVisionConfig,
  parseReplayFromPastedJson,
  saveMobileVisionConfig,
  testMobileVisionConnection,
  type MobileAiImportDraft,
} from '../ai/mobileVisionClient';
import {
  mobileMatchStore,
  type MobileMatchStore,
} from '../storage/matchStore';
import { pickMultipleImages } from '../core/mobileImagePicker';
import { triggerHaptic } from '../motion/haptics';
import {
  ClocktowerCrestIcon,
  GothicBadge,
  RoleMedallion,
  WaxSealButton,
  type GothicBadgeTone,
} from './TarotPrimitives';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
  getFactionColor,
} from '../theme/gothicTarot';

type ImportMode = 'image' | 'json';

interface SelectedImageItem {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
}

export interface AiImportModalProps {
  visible: boolean;
  customScripts: readonly SavedCustomScript[];
  store?: MobileMatchStore;
  serverBaseUrl?: string;
  authToken?: string | null;
  onClose: () => void;
  onImported: (match: Match) => void;
  testID?: string;
}

const MAX_UPLOAD_IMAGE_WIDTH = 1080;
const MAX_UPLOAD_CANVAS_HEIGHT = 12_000;
const JPEG_COMPRESSION_QUALITY = 0.82;

function resolveScriptSourceBadge(source: ResolvedImportScriptSource): {
  label: string;
  tone: GothicBadgeTone;
} {
  switch (source) {
    case 'official-match':
      return { label: '官方匹配', tone: 'klein' };
    case 'library-match':
      return { label: '剧本库匹配', tone: 'custom' };
    case 'auto-assembled':
      return { label: '自动拼装', tone: 'ink' };
    default:
      return { label: '指定剧本', tone: 'ink' };
  }
}

function formatWinnerLabel(
  winner: 'good' | 'evil' | 'other' | 'unset',
): string {
  switch (winner) {
    case 'good':
      return '善良胜';
    case 'evil':
      return '邪恶胜';
    case 'other':
      return '其他结局';
    default:
      return '未判定';
  }
}

function formatDraftIssueText(issue: ImportDraftIssue): string {
  switch (issue.messageKey) {
    case 'unmatchedRole':
      return `座位「${issue.detail ?? '未知玩家'}」的角色「${issue.rawText}」未在剧本中找到精确匹配。`;
    case 'unmatchedOverrideRole':
      return `座位「${issue.detail ?? '未知玩家'}」的认知覆盖角色「${issue.rawText}」未匹配。`;
    case 'unmatchedBluffRole':
      return `恶魔伪装角色「${issue.rawText}」未匹配。`;
    case 'emptyPlayers':
      return '未解析到有效玩家座次。';
    case 'emptyEvents':
      return '当前草稿尚未包含任何阶段日志。';
    default:
      return issue.rawText || '存在待复核项目。';
  }
}

async function compressWebImageFile(file: File): Promise<SelectedImageItem> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    throw new Error('当前环境不支持浏览器图像压缩。');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`无法读取图片：${file.name}`));
      el.src = objectUrl;
    });

    const natW = Math.max(1, img.naturalWidth || img.width || 1);
    const natH = Math.max(1, img.naturalHeight || img.height || 1);
    let scale = natW > MAX_UPLOAD_IMAGE_WIDTH ? MAX_UPLOAD_IMAGE_WIDTH / natW : 1;
    if (natH * scale > MAX_UPLOAD_CANVAS_HEIGHT) {
      scale = Math.min(scale, MAX_UPLOAD_CANVAS_HEIGHT / natH);
    }

    const targetW = Math.max(1, Math.round(natW * scale));
    const targetH = Math.max(1, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('无法初始化浏览器画布上下文。');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const dataUrl = canvas.toDataURL('image/jpeg', JPEG_COMPRESSION_QUALITY);
    return {
      id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: file.name || '复盘长图.jpg',
      dataUrl,
      width: targetW,
      height: targetH,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function AiImportModalContent({
  customScripts,
  store = mobileMatchStore,
  serverBaseUrl,
  authToken,
  onClose,
  onImported,
  testID = 'ai-import-modal',
  requestCloseRef,
}: Omit<AiImportModalProps, 'visible'> & {
  requestCloseRef: React.MutableRefObject<() => void>;
}) {
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<ImportMode>('image');
  const [config, setConfig] = useState<VisionImportConfig>({
    ...DEFAULT_VISION_IMPORT_CONFIG,
  });
  const [savedConfigSnapshot, setSavedConfigSnapshot] =
    useState<VisionImportConfig>({
      ...DEFAULT_VISION_IMPORT_CONFIG,
    });
  const [configExpanded, setConfigExpanded] = useState<boolean>(false);
  const [showApiKey, setShowApiKey] = useState<boolean>(false);
  const [testingConnection, setTestingConnection] = useState<boolean>(false);
  const [savingConfig, setSavingConfig] = useState<boolean>(false);
  const [configFeedback, setConfigFeedback] = useState<{
    tone: 'ok' | 'error';
    text: string;
  } | null>(null);

  const [selectedImages, setSelectedImages] = useState<SelectedImageItem[]>([]);
  const [compressingImages, setCompressingImages] = useState<boolean>(false);
  const [recognizing, setRecognizing] = useState<boolean>(false);
  const [imageError, setImageError] = useState<string | null>(null);

  const [jsonText, setJsonText] = useState<string>('');
  const [jsonError, setJsonError] = useState<string | null>(null);

  const [importResult, setImportResult] = useState<MobileAiImportDraft | null>(
    null,
  );
  const [editedTitle, setEditedTitle] = useState<string>('');
  const [committing, setCommitting] = useState<boolean>(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef<boolean>(true);
  const submittingRef = useRef<boolean>(false);
  const recognizingRef = useRef<boolean>(false);
  const testingRef = useRef<boolean>(false);
  const savingConfigRef = useRef<boolean>(false);
  const opTokenRef = useRef<number>(0);
  const visionAbortRef = useRef<AbortController | null>(null);

  const abortInFlightVision = useCallback(() => {
    const controller = visionAbortRef.current;
    visionAbortRef.current = null;
    if (controller) {
      controller.abort();
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    void loadMobileVisionConfig().then((loaded) => {
      if (!active || !mountedRef.current) return;
      setConfig(loaded);
      setSavedConfigSnapshot(loaded);
      if (!loaded.apiKey.trim()) {
        setConfigExpanded(true);
      }
    });
    return () => {
      active = false;
      mountedRef.current = false;
      opTokenRef.current += 1;
      submittingRef.current = false;
      recognizingRef.current = false;
      testingRef.current = false;
      savingConfigRef.current = false;
      abortInFlightVision();
    };
  }, [abortInFlightVision]);

  const activePreset = useMemo(
    () => VISION_PROVIDER_PRESETS.find((p) => p.id === config.presetId),
    [config.presetId],
  );

  const showOverseasWarning = useMemo(
    () =>
      config.useServerProxy &&
      isLikelyOverseasVisionEndpoint(config.presetId, config.baseUrl),
    [config.baseUrl, config.presetId, config.useServerProxy],
  );

  const configDirty = useMemo(
    () =>
      config.presetId !== savedConfigSnapshot.presetId ||
      config.baseUrl !== savedConfigSnapshot.baseUrl ||
      config.model !== savedConfigSnapshot.model ||
      config.apiKey !== savedConfigSnapshot.apiKey ||
      config.useServerProxy !== savedConfigSnapshot.useServerProxy,
    [config, savedConfigSnapshot],
  );

  const isBusy =
    recognizing ||
    committing ||
    compressingImages ||
    testingConnection ||
    savingConfig;

  const isDirty =
    selectedImages.length > 0 ||
    jsonText.trim().length > 0 ||
    importResult !== null ||
    editedTitle.trim().length > 0 ||
    configDirty;

  const forceClose = useCallback(() => {
    opTokenRef.current += 1;
    mountedRef.current = false;
    submittingRef.current = false;
    recognizingRef.current = false;
    testingRef.current = false;
    savingConfigRef.current = false;
    abortInFlightVision();
    onClose();
  }, [abortInFlightVision, onClose]);

  const handleRequestClose = useCallback(() => {
    if (
      isBusy ||
      submittingRef.current ||
      recognizingRef.current ||
      testingRef.current ||
      savingConfigRef.current
    ) {
      triggerHaptic('warning');
      return;
    }
    if (isDirty) {
      triggerHaptic('selection');
      setShowDiscardConfirm(true);
      return;
    }
    triggerHaptic('selection');
    forceClose();
  }, [forceClose, isBusy, isDirty]);

  const handleBusyCancel = useCallback(() => {
    triggerHaptic('warning');
    forceClose();
  }, [forceClose]);

  useEffect(() => {
    requestCloseRef.current = handleRequestClose;
  }, [handleRequestClose, requestCloseRef]);

  const handleSwitchMode = useCallback(
    (nextMode: ImportMode) => {
      if (nextMode === mode) return;
      triggerHaptic('selection');
      opTokenRef.current += 1;
      abortInFlightVision();
      recognizingRef.current = false;
      testingRef.current = false;
      setRecognizing(false);
      setTestingConnection(false);
      setMode(nextMode);
      setImportResult(null);
      setEditedTitle('');
      setCommitError(null);
      setImageError(null);
      setJsonError(null);
      setShowDiscardConfirm(false);
    },
    [abortInFlightVision, mode],
  );

  const handleSelectPreset = useCallback((presetId: VisionProviderPresetId) => {
    const preset = VISION_PROVIDER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    triggerHaptic('selection');
    setConfig((prev) => ({
      ...prev,
      presetId,
      baseUrl: preset.id === 'custom' ? prev.baseUrl : preset.baseUrl,
      model: preset.id === 'custom' ? prev.model : preset.defaultModel,
      useServerProxy: preset.overseas ? false : prev.useServerProxy,
    }));
    setConfigFeedback(null);
  }, []);

  const handleSaveConfig = useCallback(async () => {
    if (savingConfigRef.current || savingConfig) return;
    savingConfigRef.current = true;
    const token = ++opTokenRef.current;
    setSavingConfig(true);
    setConfigFeedback(null);
    try {
      await saveMobileVisionConfig(config);
      if (!mountedRef.current || opTokenRef.current !== token) return;
      setSavedConfigSnapshot(config);
      setConfigFeedback({
        tone: 'ok',
        text: '视觉识别模型设置已保存至本机安全存储。',
      });
    } catch (err) {
      if (mountedRef.current && opTokenRef.current === token) {
        setConfigFeedback({
          tone: 'error',
          text: err instanceof Error ? err.message : '保存设置失败。',
        });
      }
    } finally {
      savingConfigRef.current = false;
      if (mountedRef.current && opTokenRef.current === token) {
        setSavingConfig(false);
      }
    }
  }, [config, savingConfig]);

  const handleTestConnection = useCallback(async () => {
    if (testingRef.current || testingConnection) return;
    testingRef.current = true;
    const token = ++opTokenRef.current;
    abortInFlightVision();
    const controller = new AbortController();
    visionAbortRef.current = controller;
    setTestingConnection(true);
    setConfigFeedback(null);
    try {
      const reply = await testMobileVisionConnection(
        config,
        serverBaseUrl,
        authToken,
        { signal: controller.signal },
      );
      if (
        !mountedRef.current ||
        opTokenRef.current !== token ||
        controller.signal.aborted
      ) {
        return;
      }
      setConfigFeedback({
        tone: 'ok',
        text: `连接成功，模型返回：${reply.slice(0, 40)}`,
      });
    } catch (err) {
      if (
        !mountedRef.current ||
        opTokenRef.current !== token ||
        controller.signal.aborted ||
        (err instanceof MobileVisionError && err.code === 'aborted')
      ) {
        return;
      }
      setConfigFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : '连接测试失败。',
      });
    } finally {
      testingRef.current = false;
      if (visionAbortRef.current === controller) {
        visionAbortRef.current = null;
      }
      if (mountedRef.current && opTokenRef.current === token) {
        setTestingConnection(false);
      }
    }
  }, [abortInFlightVision, authToken, config, serverBaseUrl, testingConnection]);

  const handleWebFileChange = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const fileList = event.target.files;
      if (!fileList || fileList.length === 0) return;
      const files = Array.from(fileList);
      event.target.value = '';

      const token = ++opTokenRef.current;
      setCompressingImages(true);
      setImageError(null);
      setShowDiscardConfirm(false);
      try {
        const compressed: SelectedImageItem[] = [];
        for (const file of files) {
          const item = await compressWebImageFile(file);
          if (!mountedRef.current || opTokenRef.current !== token) return;
          compressed.push(item);
        }
        if (!mountedRef.current || opTokenRef.current !== token) return;
        setSelectedImages((prev) => [...prev, ...compressed]);
      } catch (err) {
        if (mountedRef.current && opTokenRef.current === token) {
          setImageError(
            err instanceof Error ? err.message : '图片压缩读取失败，请重试。',
          );
        }
      } finally {
        if (mountedRef.current && opTokenRef.current === token) {
          setCompressingImages(false);
        }
      }
    },
    [],
  );

  const handleNativePickImages = useCallback(async () => {
    if (compressingImages || recognizing) return;
    const token = ++opTokenRef.current;
    setCompressingImages(true);
    setImageError(null);
    setShowDiscardConfirm(false);
    try {
      const pickedList = await pickMultipleImages(6, {
        maxDimension: MAX_UPLOAD_IMAGE_WIDTH,
        quality: JPEG_COMPRESSION_QUALITY,
      });
      if (!mountedRef.current || opTokenRef.current !== token) return;
      if (pickedList.length === 0) return;
      const mapped: SelectedImageItem[] = pickedList.map((item, idx) => ({
        id: `img-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        name: item.fileName || `相册截图-${idx + 1}.jpg`,
        dataUrl: item.dataUrl,
        width: item.width,
        height: item.height,
      }));
      setSelectedImages((prev) => [...prev, ...mapped]);
    } catch (err) {
      if (mountedRef.current && opTokenRef.current === token) {
        setImageError(
          err instanceof Error
            ? err.message
            : '读取相册图片失败，请检查相册权限后重试。',
        );
      }
    } finally {
      if (mountedRef.current && opTokenRef.current === token) {
        setCompressingImages(false);
      }
    }
  }, [compressingImages, recognizing]);

  const handleRemoveImage = useCallback((id: string) => {
    triggerHaptic('selection');
    setSelectedImages((prev) => {
      const next = prev.filter((item) => item.id !== id);
      if (next.length === 0) {
        setImportResult(null);
        setEditedTitle('');
        setCommitError(null);
      }
      return next;
    });
  }, []);

  const handleRecognizeImages = useCallback(async () => {
    if (recognizingRef.current || recognizing || selectedImages.length === 0) {
      return;
    }
    recognizingRef.current = true;
    const token = ++opTokenRef.current;
    abortInFlightVision();
    const controller = new AbortController();
    visionAbortRef.current = controller;
    setRecognizing(true);
    setShowDiscardConfirm(false);
    setImageError(null);
    setCommitError(null);
    try {
      await saveMobileVisionConfig(config);
      if (
        !mountedRef.current ||
        opTokenRef.current !== token ||
        controller.signal.aborted
      ) {
        return;
      }
      setSavedConfigSnapshot(config);
      const result = await extractReplayFromImages({
        imagesDataUrls: selectedImages.map((item) => item.dataUrl),
        config,
        customScripts,
        serverBaseUrl,
        authToken,
        signal: controller.signal,
      });
      if (
        !mountedRef.current ||
        opTokenRef.current !== token ||
        controller.signal.aborted
      ) {
        return;
      }
      setImportResult(result);
      setEditedTitle(result.draft.title);
    } catch (err) {
      if (
        !mountedRef.current ||
        opTokenRef.current !== token ||
        controller.signal.aborted ||
        (err instanceof MobileVisionError && err.code === 'aborted')
      ) {
        return;
      }
      setImageError(
        err instanceof Error ? err.message : '长图识别失败，请检查配置后重试。',
      );
    } finally {
      recognizingRef.current = false;
      if (visionAbortRef.current === controller) {
        visionAbortRef.current = null;
      }
      if (mountedRef.current && opTokenRef.current === token) {
        setRecognizing(false);
      }
    }
  }, [
    abortInFlightVision,
    authToken,
    config,
    customScripts,
    recognizing,
    selectedImages,
    serverBaseUrl,
  ]);

  const handleParsePastedJson = useCallback(() => {
    setJsonError(null);
    setCommitError(null);
    setShowDiscardConfirm(false);
    try {
      const result = parseReplayFromPastedJson({
        rawText: jsonText,
        customScripts,
      });
      setImportResult(result);
      setEditedTitle(result.draft.title);
    } catch (err) {
      setJsonError(
        err instanceof Error
          ? err.message
          : '剧本文件解析失败，请检查内容格式。',
      );
    }
  }, [customScripts, jsonText]);

  const handleCommitMatch = useCallback(async () => {
    if (!importResult || submittingRef.current || committing) return;
    submittingRef.current = true;
    const token = ++opTokenRef.current;
    let committed = false;
    setCommitting(true);
    setShowDiscardConfirm(false);
    setCommitError(null);
    try {
      const finalTitle =
        editedTitle.trim() ||
        importResult.draft.title ||
        importResult.resolvedScript.snapshot.name;
      const match = buildMatchFromImportDraft(
        { ...importResult.draft, title: finalTitle },
        importResult.resolvedScript.snapshot,
        { savedScript: importResult.resolvedScript.savedScript },
      );
      if (!mountedRef.current || opTokenRef.current !== token) return;
      await store.saveMatch(match);
      if (!mountedRef.current || opTokenRef.current !== token) return;
      await store.setActiveMatchId(match.id);
      if (!mountedRef.current || opTokenRef.current !== token) return;
      committed = true;
      onImported(match);
    } catch (err) {
      if (mountedRef.current && opTokenRef.current === token) {
        setCommitError(
          err instanceof Error ? err.message : '写入本地手札失败，请重试。',
        );
      }
    } finally {
      if (!committed) {
        submittingRef.current = false;
        if (mountedRef.current && opTokenRef.current === token) {
          setCommitting(false);
        }
      }
    }
  }, [committing, editedTitle, importResult, onImported, store]);

  const totalEventsCount = useMemo(() => {
    if (!importResult) return 0;
    return importResult.draft.phases.reduce(
      (sum, phase) => sum + phase.events.length,
      0,
    );
  }, [importResult]);

  const roleMap = useMemo(() => {
    if (!importResult) return new Map();
    return new Map(
      importResult.resolvedScript.snapshot.roles.map((role) => [role.id, role]),
    );
  }, [importResult]);

  const sourceBadge = importResult
    ? resolveScriptSourceBadge(importResult.resolvedScript.source)
    : null;

  const bottomPad = Math.max(insets.bottom, SPACING.lg);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={
        Platform.OS === 'android' ? Math.max(insets.top, 24) : 0
      }
      style={styles.backdrop}
    >
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={handleRequestClose}
      />
      <View
        testID={testID}
        style={[
          styles.sheet,
          { paddingTop: Math.max(insets.top, SPACING.sm) },
        ]}
      >
        {/* Top Architectural Header */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <ClocktowerCrestIcon size={20} color={COLORS.ink} />
            <Text style={styles.headerTitle}>复盘 AI 识图导入</Text>
          </View>
          <Pressable
            testID="ai-import-close-btn"
            accessibilityRole="button"
            accessibilityLabel="关闭导入弹窗"
            onPress={handleRequestClose}
            style={({ pressed }) => [
              styles.closeBtn,
              pressed ? styles.pressed : null,
            ]}
          >
            <X size={18} strokeWidth={1.6} color={COLORS.ink} />
          </Pressable>
        </View>

        {isBusy ? (
          <View testID="modal-busy-bar" style={styles.busyBar}>
            <Text style={styles.busyBarText}>
              {recognizing
                ? '正在调用视觉模型识别复盘长图…'
                : committing
                  ? '正在写入本地手札…'
                  : compressingImages
                    ? '正在压缩所选图片…'
                    : testingConnection
                      ? '正在探测视觉模型连接…'
                      : '正在保存视觉模型设置…'}
            </Text>
            <Pressable
              testID="modal-busy-cancel-btn"
              accessibilityRole="button"
              accessibilityLabel="中止当前操作并关闭"
              onPress={handleBusyCancel}
              style={({ pressed }) => [
                styles.busyCancelBtn,
                pressed ? styles.pressed : null,
              ]}
            >
              <Text style={styles.busyCancelBtnText}>取消操作</Text>
            </Pressable>
          </View>
        ) : showDiscardConfirm && isDirty ? (
          <View testID="modal-discard-confirm" style={styles.discardBar}>
            <Text style={styles.discardBarText}>
              有未保存的导入草稿或模型设置，确定放弃并关闭？
            </Text>
            <View style={styles.discardActions}>
              <Pressable
                testID="modal-discard-keep-btn"
                accessibilityRole="button"
                onPress={() => setShowDiscardConfirm(false)}
                style={({ pressed }) => [
                  styles.discardKeepBtn,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Text style={styles.discardKeepText}>继续编辑</Text>
              </Pressable>
              <Pressable
                testID="modal-discard-confirm-btn"
                accessibilityRole="button"
                onPress={forceClose}
                style={({ pressed }) => [
                  styles.discardConfirmBtn,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Text style={styles.discardConfirmText}>放弃关闭</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: bottomPad + SPACING.lg },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Dual Mode Switcher */}
          <View style={styles.modeTrack}>
            <Pressable
              testID="ai-import-mode-image"
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === 'image' }}
              onPress={() => handleSwitchMode('image')}
              style={({ pressed }) => [
                styles.modeTab,
                mode === 'image' ? styles.modeTabActive : null,
                pressed ? styles.pressed : null,
              ]}
            >
              <ImagePlus
                size={16}
                strokeWidth={1.6}
                color={mode === 'image' ? '#FFFFFF' : COLORS.inkSecondary}
              />
              <Text
                style={[
                  styles.modeTabLabel,
                  mode === 'image' ? styles.modeTabLabelActive : null,
                ]}
              >
                长图 AI 识别
              </Text>
            </Pressable>

            <Pressable
              testID="ai-import-mode-json"
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === 'json' }}
              onPress={() => handleSwitchMode('json')}
              style={({ pressed }) => [
                styles.modeTab,
                mode === 'json' ? styles.modeTabActive : null,
                pressed ? styles.pressed : null,
              ]}
            >
              <FileJson
                size={16}
                strokeWidth={1.6}
                color={mode === 'json' ? '#FFFFFF' : COLORS.inkSecondary}
              />
              <Text
                style={[
                  styles.modeTabLabel,
                  mode === 'json' ? styles.modeTabLabelActive : null,
                ]}
              >
                粘贴剧本文件解析
              </Text>
            </Pressable>
          </View>

          {/* Collapsible Vision Model Configuration */}
          {mode === 'image' ? (
            <View style={styles.configBlock}>
              <Pressable
                testID="ai-import-config-toggle"
                accessibilityRole="button"
                accessibilityState={{ expanded: configExpanded }}
                onPress={() => {
                  triggerHaptic('selection');
                  setConfigExpanded((prev) => !prev);
                }}
                style={({ pressed }) => [
                  styles.configToggleRow,
                  pressed ? styles.pressed : null,
                ]}
              >
                <View style={styles.configToggleLeft}>
                  <SlidersHorizontal
                    size={16}
                    strokeWidth={1.6}
                    color={COLORS.klein}
                  />
                  <Text style={styles.configToggleTitle}>
                    视觉识别模型设置
                  </Text>
                  {!configExpanded && config.apiKey.trim().length > 0 ? (
                    <GothicBadge label="已填密钥" tone="klein" compact />
                  ) : null}
                </View>
                <View style={styles.configToggleRight}>
                  {!configExpanded && config.model.trim() ? (
                    <Text numberOfLines={1} style={styles.configModelMeta}>
                      {config.model}
                    </Text>
                  ) : null}
                  {configExpanded ? (
                    <ChevronUp size={16} strokeWidth={1.6} color={COLORS.ink} />
                  ) : (
                    <ChevronDown size={16} strokeWidth={1.6} color={COLORS.ink} />
                  )}
                </View>
              </Pressable>

              {configExpanded ? (
                <View style={styles.configBody}>
                  <Text style={TYPOGRAPHY.overline}>服务商预设</Text>
                  <View style={styles.presetChipWrap}>
                    {VISION_PROVIDER_PRESETS.map((preset) => {
                      const active = config.presetId === preset.id;
                      return (
                        <Pressable
                          key={preset.id}
                          testID={`ai-import-preset-${preset.id}`}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active }}
                          onPress={() => handleSelectPreset(preset.id)}
                          style={({ pressed }) => [
                            styles.presetChip,
                            active ? styles.presetChipActive : null,
                            pressed ? styles.pressed : null,
                          ]}
                        >
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.presetChipText,
                              active ? styles.presetChipTextActive : null,
                            ]}
                          >
                            {preset.labelZh}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {activePreset ? (
                    <Text style={styles.presetNote}>
                      {activePreset.noteZh}。接口密钥仅存于本机隔离安全存储，不会写入本地备份。
                    </Text>
                  ) : null}

                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>接口地址</Text>
                    <TextInput
                      testID="ai-import-base-url-input"
                      value={config.baseUrl}
                      onChangeText={(text) => {
                        setConfig((prev) => ({ ...prev, baseUrl: text }));
                        setConfigFeedback(null);
                      }}
                      placeholder="https://dashscope.aliyuncs.com/compatible-mode/v1"
                      placeholderTextColor={COLORS.inkMuted}
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={styles.textInput}
                    />
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>模型名称</Text>
                    <TextInput
                      testID="ai-import-model-input"
                      value={config.model}
                      onChangeText={(text) => {
                        setConfig((prev) => ({ ...prev, model: text }));
                        setConfigFeedback(null);
                      }}
                      placeholder="qwen-vl-max-latest"
                      placeholderTextColor={COLORS.inkMuted}
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={styles.textInput}
                    />
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>接口密钥</Text>
                    <View style={styles.keyInputRow}>
                      <TextInput
                        testID="ai-import-api-key-input"
                        value={config.apiKey}
                        onChangeText={(text) => {
                          setConfig((prev) => ({ ...prev, apiKey: text }));
                          setConfigFeedback(null);
                        }}
                        placeholder="请输入模型服务商接口密钥"
                        placeholderTextColor={COLORS.inkMuted}
                        secureTextEntry={!showApiKey}
                        autoCapitalize="none"
                        autoCorrect={false}
                        style={styles.keyInput}
                      />
                      <Pressable
                        testID="ai-import-toggle-key-visibility"
                        accessibilityRole="button"
                        accessibilityLabel={showApiKey ? '隐藏密钥' : '显示密钥'}
                        onPress={() => {
                          triggerHaptic('selection');
                          setShowApiKey((prev) => !prev);
                        }}
                        style={({ pressed }) => [
                          styles.keyVisibilityBtn,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        {showApiKey ? (
                          <EyeOff size={16} strokeWidth={1.6} color={COLORS.ink} />
                        ) : (
                          <Eye size={16} strokeWidth={1.6} color={COLORS.ink} />
                        )}
                      </Pressable>
                    </View>
                  </View>

                  {/* Server Relay Toggle */}
                  <Pressable
                    testID="ai-import-proxy-toggle"
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: config.useServerProxy }}
                    onPress={() => {
                      triggerHaptic('selection');
                      setConfig((prev) => ({
                        ...prev,
                        useServerProxy: !prev.useServerProxy,
                      }));
                      setConfigFeedback(null);
                    }}
                    style={({ pressed }) => [
                      styles.proxyToggleRow,
                      config.useServerProxy ? styles.proxyToggleRowActive : null,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <View
                      style={[
                        styles.checkboxBox,
                        config.useServerProxy ? styles.checkboxBoxChecked : null,
                      ]}
                    >
                      {config.useServerProxy ? (
                        <Check size={12} strokeWidth={2} color="#FFFFFF" />
                      ) : null}
                    </View>
                    <View style={styles.proxyToggleTextWrap}>
                      <Text style={styles.proxyToggleTitle}>
                        通过站点中转请求
                      </Text>
                      <Text style={styles.proxyToggleDesc}>
                        国内接口遇浏览器 CORS 限制时开启；服务端仅无状态转发，不存储密钥与图片。
                      </Text>
                    </View>
                  </Pressable>

                  {showOverseasWarning ? (
                    <View
                      testID="ai-import-overseas-warning"
                      style={styles.overseasWarningBox}
                    >
                      <AlertTriangle
                        size={16}
                        strokeWidth={1.6}
                        color={COLORS.crimson}
                      />
                      <Text style={styles.overseasWarningText}>
                        当前为海外视觉接口（如 Gemini / OpenAI），国内站点中转服务器通常无法直连海外节点。请取消勾选「通过站点中转请求」并改用本地直连网络。
                      </Text>
                    </View>
                  ) : null}

                  <View style={styles.configActionsRow}>
                    <WaxSealButton
                      testID="ai-import-save-config-btn"
                      label={savingConfig ? '保存中...' : '保存设置'}
                      variant="ink"
                      size="sm"
                      disabled={savingConfig}
                      onPress={() => {
                        void handleSaveConfig();
                      }}
                      style={styles.flexBtn}
                    />
                    <WaxSealButton
                      testID="ai-import-test-config-btn"
                      label={testingConnection ? '探测中...' : '测试连接'}
                      variant="gold"
                      size="sm"
                      disabled={
                        testingConnection ||
                        !config.baseUrl.trim() ||
                        !config.model.trim() ||
                        !config.apiKey.trim()
                      }
                      icon={
                        <RefreshCw
                          size={14}
                          strokeWidth={1.6}
                          color={COLORS.ink}
                        />
                      }
                      onPress={() => {
                        void handleTestConnection();
                      }}
                      style={styles.flexBtn}
                    />
                  </View>

                  {configFeedback ? (
                    <View
                      testID="ai-import-config-feedback"
                      style={
                        configFeedback.tone === 'ok'
                          ? styles.feedbackOk
                          : styles.feedbackError
                      }
                    >
                      <Text
                        style={
                          configFeedback.tone === 'ok'
                            ? styles.feedbackTextOk
                            : styles.feedbackTextError
                        }
                      >
                        {configFeedback.text}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Mode Body: Image Recognition vs Paste JSON */}
          {mode === 'image' ? (
            <View style={styles.sectionBlock}>
              {Platform.OS === 'web'
                ? React.createElement('input', {
                    ref: fileInputRef,
                    type: 'file',
                    accept: 'image/*',
                    multiple: true,
                    'data-testid': 'ai-import-file-input',
                    onChange: handleWebFileChange,
                    style: { display: 'none' },
                  })
                : null}

              <View style={styles.sectionHeaderRow}>
                <Text style={TYPOGRAPHY.overline}>复盘长图上传</Text>
                <Text style={styles.monoMeta}>
                  已选 {selectedImages.length} 张 · 自动压缩至 1080px
                </Text>
              </View>

              <View style={styles.uploadActionRow}>
                <WaxSealButton
                  testID="ai-import-pick-images-btn"
                  label={
                    compressingImages
                      ? '正在读取并压缩图片...'
                      : Platform.OS === 'web'
                        ? '选择复盘图片'
                        : '从手机相册选图'
                  }
                  variant="gold"
                  size="sm"
                  disabled={compressingImages || recognizing}
                  icon={
                    <ImagePlus
                      size={16}
                      strokeWidth={1.6}
                      color={COLORS.ink}
                    />
                  }
                  onPress={() => {
                    if (Platform.OS === 'web') {
                      fileInputRef.current?.click();
                    } else {
                      void handleNativePickImages();
                    }
                  }}
                  style={styles.flexBtn}
                />
                {selectedImages.length > 0 ? (
                  <Pressable
                    testID="ai-import-clear-images-btn"
                    accessibilityRole="button"
                    accessibilityLabel="清空已选图片"
                    disabled={recognizing}
                    onPress={() => {
                      triggerHaptic('selection');
                      setSelectedImages([]);
                      setImportResult(null);
                      setEditedTitle('');
                      setCommitError(null);
                      setImageError(null);
                    }}
                    style={({ pressed }) => [
                      styles.clearSmallBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Trash2
                      size={16}
                      strokeWidth={1.6}
                      color={COLORS.crimson}
                    />
                    <Text style={styles.clearSmallBtnText}>清空</Text>
                  </Pressable>
                ) : null}
              </View>

              {selectedImages.length > 0 ? (
                <ScrollView
                  horizontal
                  keyboardShouldPersistTaps="handled"
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.thumbStrip}
                >
                  {selectedImages.map((item, idx) => (
                    <View key={item.id} style={styles.thumbCard}>
                      <Image
                        source={{ uri: item.dataUrl }}
                        resizeMode="cover"
                        style={styles.thumbImage}
                      />
                      <View style={styles.thumbIndexTag}>
                        <Text style={styles.thumbIndexText}>
                          {String(idx + 1).padStart(2, '0')}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`移除图片 ${idx + 1}`}
                        onPress={() => handleRemoveImage(item.id)}
                        hitSlop={8}
                        style={({ pressed }) => [
                          styles.thumbRemoveBtn,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <X size={14} strokeWidth={1.6} color="#FFFFFF" />
                      </Pressable>
                      <Text numberOfLines={1} style={styles.thumbMeta}>
                        {item.width > 0 && item.height > 0
                          ? `${item.width}×${item.height}`
                          : item.name}
                      </Text>
                    </View>
                  ))}
                </ScrollView>
              ) : (
                <View style={styles.emptyUploadHint}>
                  <Text style={styles.emptyUploadHintText}>
                    {Platform.OS === 'web'
                      ? '支持多选复盘长图或分屏截图，系统将在本地画布压缩至宽度不超过 1080px 后发送至已设置的视觉识别模型。'
                      : '支持从手机相册多选复盘长图或聊天截图，压缩后发送至已设置的视觉识别模型自动识别入库。'}
                  </Text>
                </View>
              )}

              <WaxSealButton
                testID="ai-import-start-recognize-btn"
                label={recognizing ? '正在识别复盘长图...' : '开始识别'}
                variant="klein"
                fullWidth
                disabled={
                  recognizing ||
                  compressingImages ||
                  selectedImages.length === 0
                }
                icon={
                  recognizing ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : undefined
                }
                onPress={() => {
                  void handleRecognizeImages();
                }}
              />

              {imageError ? (
                <View testID="ai-import-image-error" style={styles.feedbackError}>
                  <Text style={styles.feedbackTextError}>{imageError}</Text>
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.sectionBlock}>
              <View style={styles.sectionHeaderRow}>
                <Text style={TYPOGRAPHY.overline}>离线剧本文件文本</Text>
                <Text style={styles.monoMeta}>零额度消耗 · 自动识别剧本</Text>
              </View>

              <TextInput
                testID="ai-import-json-input"
                value={jsonText}
                onChangeText={(text) => {
                  setJsonText(text);
                  setJsonError(null);
                  if (!text.trim()) {
                    setImportResult(null);
                    setEditedTitle('');
                    setCommitError(null);
                  }
                }}
                multiline
                textAlignVertical="top"
                placeholder="请粘贴复盘剧本文件文本或包含代码块的完整回复内容..."
                placeholderTextColor={COLORS.inkMuted}
                style={styles.jsonTextArea}
              />

              <View style={styles.configActionsRow}>
                <WaxSealButton
                  testID="ai-import-parse-btn"
                  label="解析复盘"
                  variant="klein"
                  disabled={!jsonText.trim()}
                  onPress={handleParsePastedJson}
                  style={styles.flexBtn}
                />
                {jsonText.trim().length > 0 ? (
                  <Pressable
                    testID="ai-import-clear-json-btn"
                    accessibilityRole="button"
                    accessibilityLabel="清空粘贴文本"
                    onPress={() => {
                      triggerHaptic('selection');
                      setJsonText('');
                      setJsonError(null);
                      setImportResult(null);
                      setEditedTitle('');
                      setCommitError(null);
                    }}
                    style={({ pressed }) => [
                      styles.clearSmallBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Trash2 size={16} strokeWidth={1.6} color={COLORS.crimson} />
                    <Text style={styles.clearSmallBtnText}>清空</Text>
                  </Pressable>
                ) : null}
              </View>

              {jsonError ? (
                <View testID="ai-import-json-error" style={styles.feedbackError}>
                  <Text style={styles.feedbackTextError}>{jsonError}</Text>
                </View>
              ) : null}
            </View>
          )}

          {/* Draft Preview & Commit Pane */}
          {importResult && sourceBadge ? (
            <View testID="ai-import-review-pane" style={styles.reviewPane}>
              <View style={styles.reviewTopAccent} />

              <View style={styles.reviewHeaderRow}>
                <View style={styles.reviewTitleGroup}>
                  <Text style={TYPOGRAPHY.overline}>解析草稿预览</Text>
                  <Text numberOfLines={1} style={styles.reviewScriptName}>
                    {importResult.resolvedScript.snapshot.name}
                  </Text>
                </View>
                <GothicBadge
                  testID="ai-import-script-source-badge"
                  label={sourceBadge.label}
                  tone={sourceBadge.tone}
                />
              </View>

              <Text style={styles.reviewScriptMeta}>
                角色目录：官方 {importResult.resolvedScript.officialRoleCount} · 自制{' '}
                {importResult.resolvedScript.customRoleCount}
              </Text>

              {/* Editable Title */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>对局标题</Text>
                <TextInput
                  testID="ai-import-title-input"
                  value={editedTitle}
                  onChangeText={setEditedTitle}
                  placeholder={importResult.resolvedScript.snapshot.name}
                  placeholderTextColor={COLORS.inkMuted}
                  style={styles.textInput}
                  maxLength={60}
                />
              </View>

              {/* Architectural Metrics Strip */}
              <View style={styles.metricsStrip}>
                <View style={styles.metricCell}>
                  <Text style={styles.metricValue}>
                    {importResult.draft.players.length}
                  </Text>
                  <Text style={styles.metricLabel}>座位</Text>
                </View>
                <View style={[styles.metricCell, styles.metricCellBorder]}>
                  <Text style={styles.metricValue}>
                    {importResult.draft.phases.length}
                  </Text>
                  <Text style={styles.metricLabel}>阶段</Text>
                </View>
                <View style={[styles.metricCell, styles.metricCellBorder]}>
                  <Text style={styles.metricValue}>{totalEventsCount}</Text>
                  <Text style={styles.metricLabel}>日志条数</Text>
                </View>
                <View style={[styles.metricCell, styles.metricCellBorder]}>
                  <Text
                    style={[
                      styles.metricOutcome,
                      importResult.draft.winner === 'evil'
                        ? { color: COLORS.crimson }
                        : importResult.draft.winner === 'good'
                          ? { color: COLORS.klein }
                          : null,
                    ]}
                  >
                    {formatWinnerLabel(importResult.draft.winner)}
                  </Text>
                  <Text style={styles.metricLabel}>结局</Text>
                </View>
              </View>

              {/* Draft Warnings */}
              {importResult.draft.issues.length > 0 ? (
                <View
                  testID="ai-import-warnings-list"
                  style={styles.warningsBox}
                >
                  <View style={styles.warningsHeader}>
                    <AlertTriangle
                      size={16}
                      strokeWidth={1.6}
                      color={COLORS.crimson}
                    />
                    <Text style={styles.warningsTitle}>
                      发现 {importResult.draft.issues.length} 项待核对提示
                    </Text>
                  </View>
                  {importResult.draft.issues.map((issue) => (
                    <Text key={issue.id} style={styles.warningItemText}>
                      · {formatDraftIssueText(issue)}
                    </Text>
                  ))}
                </View>
              ) : null}

              {/* Seat List with Cold Marble RoleMedallion */}
              <View style={styles.seatListBlock}>
                <Text style={TYPOGRAPHY.overline}>座次与初始角色</Text>
                <View style={styles.seatListRows}>
                  {importResult.draft.players.map((seat, idx) => {
                    const mainRole = seat.roleId
                      ? roleMap.get(seat.roleId)
                      : undefined;
                    const overrideRole = seat.cognitiveOverrideRoleId
                      ? roleMap.get(seat.cognitiveOverrideRoleId)
                      : undefined;
                    const displayRoleName = mainRole
                      ? localizeRoleName(mainRole, 'zh-CN')
                      : seat.rawRoleText || '未识别角色';
                    const displayOverrideName = overrideRole
                      ? localizeRoleName(overrideRole, 'zh-CN')
                      : seat.rawOverrideText;
                    const roleColor = mainRole
                      ? getFactionColor(mainRole.faction)
                      : COLORS.inkMuted;
                    const isLast = idx === importResult.draft.players.length - 1;

                    return (
                      <View
                        key={seat.id}
                        style={[
                          styles.seatRow,
                          !isLast ? styles.seatRowDivider : null,
                        ]}
                      >
                        <RoleMedallion
                          roleName={displayRoleName}
                          faction={mainRole?.faction}
                          imageUrl={mainRole?.imageUrl}
                          size={40}
                          seatNumber={seat.seatIndex + 1}
                          overrideRoleName={displayOverrideName}
                          overrideImageUrl={overrideRole?.imageUrl}
                          overrideFaction={overrideRole?.faction}
                        />
                        <View style={styles.seatInfoCol}>
                          <Text numberOfLines={1} style={styles.seatPlayerName}>
                            {seat.name}
                          </Text>
                          <View style={styles.seatRoleMetaRow}>
                            <Text
                              numberOfLines={1}
                              style={[styles.seatRoleText, { color: roleColor }]}
                            >
                              {displayRoleName}
                            </Text>
                            {displayOverrideName ? (
                              <GothicBadge
                                label={`实为 ${displayOverrideName}`}
                                tone="klein"
                                compact
                              />
                            ) : null}
                            {!mainRole && seat.rawRoleText ? (
                              <GothicBadge
                                label="未匹配"
                                tone="crimson"
                                compact
                              />
                            ) : null}
                          </View>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>

              {commitError ? (
                <View style={styles.feedbackError}>
                  <Text style={styles.feedbackTextError}>{commitError}</Text>
                </View>
              ) : null}

              <WaxSealButton
                testID="ai-import-commit-btn"
                label={committing ? '正在写入手札...' : '确认入库并打开手札'}
                variant="klein"
                fullWidth
                disabled={committing}
                onPress={() => {
                  void handleCommitMatch();
                }}
              />
            </View>
          ) : null}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

/**
 * Mobile AI vision & offline JSON replay import modal.
 * Strictly adheres to the Constructivist marble-white / charcoal / Klein Blue geometry system.
 */
export function AiImportModal({
  visible,
  customScripts,
  store,
  serverBaseUrl,
  authToken,
  onClose,
  onImported,
  testID = 'ai-import-modal',
}: AiImportModalProps) {
  const requestCloseRef = useRef<() => void>(onClose);
  useEffect(() => {
    if (!visible) {
      requestCloseRef.current = onClose;
    }
  }, [onClose, visible]);

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="slide"
      onRequestClose={() => requestCloseRef.current()}
    >
      {visible ? (
        <AiImportModalContent
          customScripts={customScripts}
          store={store}
          serverBaseUrl={serverBaseUrl}
          authToken={authToken}
          onClose={onClose}
          onImported={onImported}
          testID={testID}
          requestCloseRef={requestCloseRef}
        />
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: COLORS.scrim,
    justifyContent: 'flex-end',
  },
  sheet: {
    flex: 1,
    marginTop: 24,
    backgroundColor: COLORS.canvas,
    borderTopLeftRadius: RADII.sm,
    borderTopRightRadius: RADII.sm,
    borderWidth: 1.5,
    borderBottomWidth: 0,
    borderColor: COLORS.ink,
    overflow: 'hidden',
  },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.ink,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.ink,
    letterSpacing: 0.3,
  },
  closeBtn: {
    width: 44,
    height: 44,
    marginRight: -SPACING.sm,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    gap: SPACING.md,
  },
  modeTrack: {
    flexDirection: 'row',
    gap: SPACING.xs,
    padding: SPACING.xs,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  modeTab: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    borderRadius: RADII.xs,
    backgroundColor: 'transparent',
  },
  modeTabActive: {
    backgroundColor: COLORS.klein,
  },
  modeTabLabel: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  modeTabLabelActive: {
    fontWeight: '600',
    color: '#FFFFFF',
  },
  configBlock: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    overflow: 'hidden',
  },
  configToggleRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
  },
  configToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    flexShrink: 1,
  },
  configToggleTitle: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  configToggleRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    maxWidth: '45%',
  },
  configModelMeta: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  configBody: {
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    padding: SPACING.md,
    gap: SPACING.sm,
    backgroundColor: COLORS.surface,
  },
  presetChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  presetChip: {
    minHeight: 44,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetChipActive: {
    borderColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  presetChipText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  presetChipTextActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  presetNote: {
    fontFamily: FONTS.body,
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.inkMuted,
  },
  fieldGroup: {
    gap: SPACING.xs,
  },
  fieldLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  textInput: {
    minHeight: 44,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    paddingHorizontal: SPACING.md,
    fontFamily: FONTS.body,
    fontSize: 13,
    color: COLORS.ink,
  },
  keyInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
  },
  keyInput: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: SPACING.md,
    fontFamily: FONTS.mono,
    fontSize: 12,
    color: COLORS.ink,
  },
  keyVisibilityBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderLeftWidth: 1,
    borderLeftColor: COLORS.hairline,
  },
  proxyToggleRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
  },
  proxyToggleRowActive: {
    borderColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  checkboxBox: {
    width: 18,
    height: 18,
    marginTop: 2,
    borderRadius: RADII.xs,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxBoxChecked: {
    borderColor: COLORS.klein,
    backgroundColor: COLORS.klein,
  },
  proxyToggleTextWrap: {
    flex: 1,
    gap: 2,
  },
  proxyToggleTitle: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  proxyToggleDesc: {
    fontFamily: FONTS.body,
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.inkSecondary,
  },
  overseasWarningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    padding: SPACING.sm,
    borderRadius: RADII.sm,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.crimson,
    backgroundColor: COLORS.crimsonTint,
  },
  overseasWarningText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 11,
    lineHeight: 17,
    color: COLORS.crimson,
  },
  configActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  flexBtn: {
    flex: 1,
  },
  feedbackOk: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  feedbackTextOk: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.klein,
  },
  feedbackError: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.crimson,
    backgroundColor: COLORS.crimsonTint,
  },
  feedbackTextError: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.crimson,
  },
  sectionBlock: {
    gap: SPACING.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    padding: SPACING.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  monoMeta: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  uploadActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  clearSmallBtn: {
    minHeight: 44,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.crimson,
    backgroundColor: COLORS.crimsonTint,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
  },
  clearSmallBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.crimson,
  },
  thumbStrip: {
    gap: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  thumbCard: {
    width: 96,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.elevated,
    overflow: 'hidden',
    position: 'relative',
  },
  thumbImage: {
    width: 94,
    height: 112,
    backgroundColor: COLORS.elevated,
  },
  thumbIndexTag: {
    position: 'absolute',
    top: SPACING.xs,
    left: SPACING.xs,
    paddingHorizontal: SPACING.xs,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.ink,
  },
  thumbIndexText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '600',
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  thumbRemoveBtn: {
    position: 'absolute',
    top: SPACING.xs,
    right: SPACING.xs,
    width: 32,
    height: 32,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.crimson,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbMeta: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    color: COLORS.inkSecondary,
    textAlign: 'center',
    paddingVertical: SPACING.xs,
    backgroundColor: COLORS.surface,
    fontVariant: ['tabular-nums'],
  },
  emptyUploadHint: {
    padding: SPACING.md,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.elevated,
  },
  emptyUploadHintText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  nativeGuideBox: {
    gap: SPACING.sm,
    padding: SPACING.md,
    backgroundColor: COLORS.elevated,
    borderRadius: RADII.sm,
  },
  nativeGuideTitle: {
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
  },
  nativeGuideBody: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  jsonTextArea: {
    minHeight: 148,
    maxHeight: 240,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    padding: SPACING.md,
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.ink,
  },
  reviewPane: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderRadius: RADII.sm,
    padding: SPACING.md,
    gap: SPACING.md,
    position: 'relative',
    overflow: 'hidden',
  },
  reviewTopAccent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 3,
    backgroundColor: COLORS.klein,
  },
  reviewHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingTop: SPACING.xs,
  },
  reviewTitleGroup: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  reviewScriptName: {
    fontFamily: FONTS.display,
    fontSize: 17,
    fontWeight: '600',
    color: COLORS.ink,
  },
  reviewScriptMeta: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    marginTop: -SPACING.xs,
    fontVariant: ['tabular-nums'],
  },
  metricsStrip: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.canvas,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.sm,
    gap: 2,
  },
  metricCellBorder: {
    borderLeftWidth: 1,
    borderLeftColor: COLORS.hairline,
  },
  metricValue: {
    fontFamily: FONTS.mono,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  metricOutcome: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  metricLabel: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  warningsBox: {
    padding: SPACING.sm,
    borderRadius: RADII.sm,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.crimson,
    backgroundColor: COLORS.crimsonTint,
    gap: SPACING.xs,
  },
  warningsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  warningsTitle: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.crimson,
  },
  warningItemText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.crimson,
  },
  seatListBlock: {
    gap: SPACING.xs,
  },
  seatListRows: {
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  seatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  seatRowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  seatInfoCol: {
    flex: 1,
    minWidth: 0,
    gap: SPACING.xs,
  },
  seatPlayerName: {
    fontFamily: FONTS.body,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.ink,
  },
  seatRoleMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  seatRoleText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
  },
  busyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.kleinTint,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.klein,
  },
  busyBarText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
  },
  busyCancelBtn: {
    minHeight: 34,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.crimson,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  busyCancelBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.crimson,
  },
  discardBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.crimsonTint,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.crimson,
  },
  discardBarText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
  },
  discardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  discardKeepBtn: {
    minHeight: 34,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discardKeepText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
  },
  discardConfirmBtn: {
    minHeight: 34,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.crimson,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discardConfirmText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  pressed: {
    opacity: 0.78,
  },
});
