import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { confirm as confirmDialog, open } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";

type MediaFile = {
  name: string;
  extension: string;
  size_bytes: number;
  modified_ms: number | null;
  path: string;
  drive: string;
};

type CandidateSource = {
  drive: string;
  path: string;
  media_count: number;
};

type ScanResult = {
  sources: CandidateSource[];
  files: MediaFile[];
  warnings: string[];
};

type ImportFileRequest = {
  name: string;
  target_name: string;
  extension: string;
  size_bytes: number;
  path: string;
  shoot_date: string;
  metadata: MediaMetadata | null;
};

type ImportRequest = {
  destination_root: string;
  project_name: string;
  project_template: string;
  files: ImportFileRequest[];
};

type ImportPlanItem = {
  source: string;
  destination: string | null;
  status: "ready" | "duplicate" | "conflict" | "missing";
  message: string;
};

type ImportPlan = {
  project_dir: string;
  items: ImportPlanItem[];
  ready_files: number;
  duplicate_files: number;
  conflict_files: number;
  missing_files: number;
};

type ImportPreflight = {
  plan: ImportPlan;
  selected_files: number;
  selected_bytes: number;
  bytes_to_copy: number;
  available_bytes: number | null;
  enough_space: boolean;
  warnings: string[];
};

type ImportProgress = {
  job_id: string;
  total_files: number;
  current_index: number;
  current_file: string | null;
  copied_files: number;
  skipped_files: number;
  failed_files: number;
  cancelled_files: number;
  cancelled: boolean;
  total_bytes: number;
  completed_bytes: number;
  message: string;
};

type ImportOutcome = {
  name: string;
  original_name: string | null;
  source: string;
  destination: string | null;
  status: string;
  message: string;
  metadata: MediaMetadata | null;
};

type MediaMetadata = {
  path: string;
  duration_seconds: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  codec: string | null;
  media_kind: string;
  error: string | null;
};

type MetadataResult = {
  items: MediaMetadata[];
  warnings: string[];
};

type ThumbnailFileRequest = {
  path: string;
  extension: string;
  size_bytes: number;
  modified_ms: number | null;
};

type ThumbnailRequest = {
  files: ThumbnailFileRequest[];
};

type ThumbnailItem = {
  source: string;
  thumbnail_path: string | null;
  cached: boolean;
  error: string | null;
};

type ThumbnailResult = {
  items: ThumbnailItem[];
  warnings: string[];
};

type ThumbnailCacheStatus = {
  cache_dir: string;
  file_count: number;
  total_bytes: number;
};

type ThumbnailState = {
  url: string | null;
  cached: boolean;
  error: string | null;
};

type ImportHistoryEntry = {
  job_id: string;
  started_ms: number;
  finished_ms: number;
  destination_root: string;
  project_dir: string;
  report_json_path: string | null;
  report_text_path: string | null;
  total_files: number;
  copied_files: number;
  skipped_files: number;
  failed_files: number;
  cancelled_files: number;
  cancelled: boolean;
  total_bytes: number;
  completed_bytes: number;
};

type ImportHistoryResult = {
  history_path: string;
  entries: ImportHistoryEntry[];
};

type ImportSummary = {
  job_id: string;
  started_ms: number;
  finished_ms: number;
  destination_root: string;
  project_dir: string;
  project_template?: string;
  report_json_path: string | null;
  report_text_path: string | null;
  history_path: string | null;
  report_errors: string[];
  total_files: number;
  copied_files: number;
  skipped_files: number;
  failed_files: number;
  cancelled_files: number;
  cancelled: boolean;
  total_bytes: number;
  completed_bytes: number;
  outcomes: ImportOutcome[];
};

type Locale = "en" | "zh";
type TypeFilter = "all" | "video" | "photo" | "sidecar";
type NamingRule = "original" | "date_sequence_original" | "project_date_sequence";
type ProjectTemplate = "standard" | "vlog" | "ride" | "review" | "timelapse";

type MessageKey = keyof (typeof messages)["en"];

const LANGUAGE_STORAGE_KEY = "dji-desk-importer-language";
const messages = {
  en: {
    appTitle: "Media intake prototype",
    language: "Language",
    scanDrives: "Scan Drives",
    readyToScan: "Ready to scan",
    importSetup: "Import Setup",
    projectName: "Project name",
    projectTemplate: "Project template",
    templateStandard: "Standard",
    templateVlog: "Vlog",
    templateRide: "Ride",
    templateReview: "Review",
    templateTimelapse: "Timelapse",
    namingRule: "Naming rule",
    namingOriginal: "Keep original names",
    namingDateSequenceOriginal: "Date + sequence + original",
    namingProjectDateSequence: "Project + date + sequence",
    destinationFolder: "Destination folder",
    browse: "Browse...",
    selectAll: "Select all",
    startImport: "Start Import",
    cancelImport: "Cancel Import",
    importTaskIdle: "Import task idle",
    detectedSources: "Detected Sources",
    warnings: "Warnings",
    importHistory: "Import History",
    refresh: "Refresh",
    historyNotLoaded: "History not loaded",
    loadingHistory: "Loading history...",
    noHistory: "No imports yet",
    historyLoaded: "history entries",
    historyLoadFailed: "Could not load history",
    openProject: "Open Project",
    openReport: "Open Report",
    viewDetails: "View Details",
    reportDetails: "Report Details",
    selectHistoryItem: "Select a history item",
    loadingReport: "Loading report...",
    reportLoadFailed: "Could not load report",
    quickPreview: "Quick Preview",
    closePreview: "Close",
    openFile: "Open File",
    originalName: "Original name",
    importedName: "Imported name",
    previewNotAvailable: "Preview not available",
    previewHint: "Generate thumbnails to see a larger preview.",
    videoUnsupported: "Your system webview cannot play this video format.",
    videoDecodeHint: "This may be HEVC/H.265 or another codec unsupported by the system WebView.",
    imageLoadFailed: "Preview image failed to load.",
    videoLoadFailed: "Video preview failed to load.",
    previewFallback: "Use Open File to view it with your system player.",
    thumbnailReady: "Preview ready",
    previewDiagnostics: "Preview diagnostics",
    fileDetails: "File Details",
    cachedThumbnail: "Cached thumbnail",
    source: "Source",
    copiedCount: "Copied",
    skippedCount: "Skipped",
    failedCount: "Failed",
    cancelledCount: "Cancelled",
    metadata: "Metadata",
    openFailed: "Open failed",
    mediaFiles: "Media Files",
    tableSelect: "Select",
    tablePlan: "Plan",
    tablePreview: "Preview",
    tableImportAs: "Import as",
    tableName: "Name",
    tableType: "Type",
    tableSize: "Size",
    tableModified: "Modified",
    tableDuration: "Duration",
    tableResolution: "Resolution",
    tableFps: "FPS",
    tableCodec: "Codec",
    tablePath: "Path",
    typeFilter: "Type",
    dateFilter: "Date",
    allTypes: "All types",
    allDates: "All dates",
    video: "Video",
    photo: "Photo",
    sidecar: "Sidecar",
    visible: "visible",
    selectVisible: "Select visible",
    clearVisible: "Clear visible",
    analyzeMetadata: "Analyze Metadata",
    generateThumbnails: "Generate Thumbnails",
    clearThumbnailCache: "Clear Cache",
    thumbnailCacheStatus: "Thumbnail cache",
    clearingThumbnailCache: "Clearing cache...",
    thumbnailCacheCleared: "Thumbnail cache cleared",
    thumbnailCacheUnavailable: "Thumbnail cache unavailable",
    metadataNotAnalyzed: "Metadata not analyzed",
    analyzingMetadata: "Analyzing metadata...",
    metadataAnalyzed: "metadata items analyzed",
    metadataAnalyzeFailed: "Metadata analysis failed",
    generatingThumbnails: "Generating thumbnails...",
    thumbnailQueueRunning: "Generating previews",
    thumbnailQueueComplete: "preview queue complete",
    thumbnailsGenerated: "thumbnails generated",
    thumbnailGenerateFailed: "Thumbnail generation failed",
    previewNotGenerated: "No preview",
    previewUnavailable: "Unavailable",
    mediaFilesFound: "media files found",
    sourceFolders: "source folders",
    selected: "selected",
    unknown: "Unknown",
    unknownDate: "UnknownDate",
    noSources: "No DJI-style media folders found yet.",
    noWarnings: "No warnings",
    noFiles: "Connect a camera or SD card, then scan.",
    filesSuffix: "files",
    unchecked: "Unchecked",
    ready: "Ready",
    duplicate: "Duplicate",
    rename: "Rename",
    missing: "Missing",
    noFilesToCheck: "No files to check",
    enterDestination: "Enter a destination folder to check duplicates",
    checkingDestination: "Checking destination...",
    duplicateCheckUnavailable: "Duplicate check unavailable",
    folderPickerUnavailable: "Folder picker unavailable",
    chooseDestinationFirst: "Choose a destination folder first.",
    selectFileFirst: "Select at least one media file.",
    scanning: "Scanning Windows drives...",
    scanComplete: "Scan complete",
    scanFailed: "Scan failed",
    importTaskStarted: "Import task started",
    importFailedToStart: "Import failed to start",
    preflightFailed: "Preflight check failed",
    notEnoughSpace: "Not enough free space",
    importConfirmationTitle: "Confirm import",
    importConfirmationIntro: "Start this import?",
    destination: "Destination",
    selectedFiles: "Selected files",
    selectedSize: "Selected size",
    willCopy: "Will copy",
    availableSpace: "Available space",
    unknownSpace: "Unknown",
    readyCount: "Ready",
    duplicateCount: "Duplicates",
    renameCount: "Renamed",
    missingCount: "Missing",
    warningsLabel: "Warnings",
    importCancelled: "Import cancelled",
    cancellingImport: "Cancelling import...",
    cancelFailed: "Cancel failed",
    importComplete: "Import complete",
    copied: "copied",
    skipped: "skipped",
    failed: "failed",
    cancelled: "cancelled",
    verifiedBySize: "verified by size",
    jsonReport: "JSON report",
    textReport: "Text report",
    history: "History",
    reportWarnings: "Report Warnings",
    failedTitle: "Failed",
    skippedTitle: "Skipped",
    copiedTitle: "Copied",
    cancelledTitle: "Cancelled",
    moreInReport: "more in the report file",
    of: "of",
  },
  zh: {
    appTitle: "素材导入原型",
    language: "语言",
    scanDrives: "扫描盘符",
    readyToScan: "准备扫描",
    importSetup: "导入设置",
    projectName: "项目名",
    projectTemplate: "项目模板",
    templateStandard: "标准",
    templateVlog: "Vlog",
    templateRide: "骑行",
    templateReview: "评测",
    templateTimelapse: "延时摄影",
    namingRule: "命名规则",
    namingOriginal: "保留原文件名",
    namingDateSequenceOriginal: "日期 + 序号 + 原文件名",
    namingProjectDateSequence: "项目名 + 日期 + 序号",
    destinationFolder: "目标文件夹",
    browse: "浏览...",
    selectAll: "全选",
    startImport: "开始导入",
    cancelImport: "取消导入",
    importTaskIdle: "导入任务空闲",
    detectedSources: "检测到的来源",
    warnings: "警告",
    importHistory: "导入历史",
    refresh: "刷新",
    historyNotLoaded: "尚未加载历史",
    loadingHistory: "正在加载历史...",
    noHistory: "还没有导入记录",
    historyLoaded: "条历史记录",
    historyLoadFailed: "无法加载历史",
    openProject: "打开项目",
    openReport: "打开报告",
    viewDetails: "查看详情",
    reportDetails: "报告详情",
    selectHistoryItem: "选择一条历史记录",
    loadingReport: "正在加载报告...",
    reportLoadFailed: "无法加载报告",
    quickPreview: "快速预览",
    closePreview: "关闭",
    openFile: "打开文件",
    originalName: "原文件名",
    importedName: "导入后文件名",
    previewNotAvailable: "暂无预览",
    previewHint: "先生成缩略图即可查看较大预览。",
    videoUnsupported: "当前系统 WebView 无法播放此视频格式。",
    videoDecodeHint: "这可能是 HEVC/H.265 或其他当前系统 WebView 不支持的编码。",
    imageLoadFailed: "预览图片加载失败。",
    videoLoadFailed: "视频预览加载失败。",
    previewFallback: "可使用“打开文件”交给系统播放器查看。",
    thumbnailReady: "预览可用",
    previewDiagnostics: "预览诊断",
    fileDetails: "文件详情",
    cachedThumbnail: "已缓存缩略图",
    source: "来源",
    copiedCount: "复制",
    skippedCount: "跳过",
    failedCount: "失败",
    cancelledCount: "取消",
    metadata: "元数据",
    openFailed: "打开失败",
    mediaFiles: "素材文件",
    tableSelect: "选择",
    tablePlan: "计划",
    tablePreview: "预览",
    tableImportAs: "导入为",
    tableName: "名称",
    tableType: "类型",
    tableSize: "大小",
    tableModified: "修改时间",
    tableDuration: "时长",
    tableResolution: "分辨率",
    tableFps: "FPS",
    tableCodec: "编码",
    tablePath: "路径",
    typeFilter: "类型",
    dateFilter: "日期",
    allTypes: "全部类型",
    allDates: "全部日期",
    video: "视频",
    photo: "照片",
    sidecar: "附属文件",
    visible: "可见",
    selectVisible: "选择可见",
    clearVisible: "清除可见",
    analyzeMetadata: "分析元数据",
    generateThumbnails: "生成缩略图",
    clearThumbnailCache: "清理缓存",
    thumbnailCacheStatus: "缩略图缓存",
    clearingThumbnailCache: "正在清理缓存...",
    thumbnailCacheCleared: "缩略图缓存已清理",
    thumbnailCacheUnavailable: "缩略图缓存不可用",
    metadataNotAnalyzed: "尚未分析元数据",
    analyzingMetadata: "正在分析元数据...",
    metadataAnalyzed: "条元数据已分析",
    metadataAnalyzeFailed: "元数据分析失败",
    generatingThumbnails: "正在生成缩略图...",
    thumbnailQueueRunning: "正在生成预览",
    thumbnailQueueComplete: "预览队列完成",
    thumbnailsGenerated: "张缩略图已生成",
    thumbnailGenerateFailed: "缩略图生成失败",
    previewNotGenerated: "无预览",
    previewUnavailable: "不可用",
    mediaFilesFound: "个素材文件",
    sourceFolders: "个来源文件夹",
    selected: "已选择",
    unknown: "未知",
    unknownDate: "未知日期",
    noSources: "还没有找到 DJI 风格的素材文件夹。",
    noWarnings: "没有警告",
    noFiles: "连接相机或 SD 卡，然后扫描。",
    filesSuffix: "个文件",
    unchecked: "未检查",
    ready: "可复制",
    duplicate: "重复",
    rename: "改名",
    missing: "缺失",
    noFilesToCheck: "没有可检查的文件",
    enterDestination: "输入目标文件夹以检查重复文件",
    checkingDestination: "正在检查目标位置...",
    duplicateCheckUnavailable: "重复检查不可用",
    folderPickerUnavailable: "文件夹选择器不可用",
    chooseDestinationFirst: "请先选择目标文件夹。",
    selectFileFirst: "请至少选择一个素材文件。",
    scanning: "正在扫描 Windows 盘符...",
    scanComplete: "扫描完成",
    scanFailed: "扫描失败",
    importTaskStarted: "导入任务已启动",
    importFailedToStart: "导入启动失败",
    preflightFailed: "导入前检查失败",
    notEnoughSpace: "目标盘空间不足",
    importConfirmationTitle: "确认导入",
    importConfirmationIntro: "开始这次导入吗？",
    destination: "目标位置",
    selectedFiles: "已选文件",
    selectedSize: "已选大小",
    willCopy: "将复制",
    availableSpace: "可用空间",
    unknownSpace: "未知",
    readyCount: "可复制",
    duplicateCount: "重复",
    renameCount: "改名",
    missingCount: "缺失",
    warningsLabel: "警告",
    importCancelled: "已取消导入",
    cancellingImport: "正在取消导入...",
    cancelFailed: "取消失败",
    importComplete: "导入完成",
    copied: "已复制",
    skipped: "已跳过",
    failed: "失败",
    cancelled: "已取消",
    verifiedBySize: "已按大小校验",
    jsonReport: "JSON 报告",
    textReport: "文本报告",
    history: "历史记录",
    reportWarnings: "报告警告",
    failedTitle: "失败",
    skippedTitle: "跳过",
    copiedTitle: "复制",
    cancelledTitle: "取消",
    moreInReport: "个更多条目在报告文件中",
    of: "/",
  },
} satisfies Record<Locale, Record<string, string>>;

const scanButton = document.querySelector<HTMLButtonElement>("#scan-button");
const importButton = document.querySelector<HTMLButtonElement>("#import-button");
const cancelImportButton =
  document.querySelector<HTMLButtonElement>("#cancel-import-button");
const chooseDestinationButton = document.querySelector<HTMLButtonElement>(
  "#choose-destination-button",
);
const languageSelect =
  document.querySelector<HTMLSelectElement>("#language-select");
const selectAllInput = document.querySelector<HTMLInputElement>("#select-all");
const projectNameInput =
  document.querySelector<HTMLInputElement>("#project-name");
const projectTemplateSelect =
  document.querySelector<HTMLSelectElement>("#project-template");
const namingRuleSelect =
  document.querySelector<HTMLSelectElement>("#naming-rule");
const destinationRootInput =
  document.querySelector<HTMLInputElement>("#destination-root");
const typeFilterSelect =
  document.querySelector<HTMLSelectElement>("#type-filter");
const dateFilterSelect =
  document.querySelector<HTMLSelectElement>("#date-filter");
const selectVisibleButton =
  document.querySelector<HTMLButtonElement>("#select-visible-button");
const clearVisibleButton =
  document.querySelector<HTMLButtonElement>("#clear-visible-button");
const analyzeMetadataButton =
  document.querySelector<HTMLButtonElement>("#analyze-metadata-button");
const generateThumbnailsButton =
  document.querySelector<HTMLButtonElement>("#generate-thumbnails-button");
const clearThumbnailCacheButton =
  document.querySelector<HTMLButtonElement>("#clear-thumbnail-cache-button");
const thumbnailCacheStatusEl =
  document.querySelector<HTMLElement>("#thumbnail-cache-status");
const visibleSummaryEl =
  document.querySelector<HTMLElement>("#visible-summary");
const metadataStatusEl =
  document.querySelector<HTMLElement>("#metadata-status");
const selectedSummaryEl =
  document.querySelector<HTMLElement>("#selected-summary");
const planSummaryEl = document.querySelector<HTMLElement>("#plan-summary");
const importProgressEl =
  document.querySelector<HTMLProgressElement>("#import-progress");
const importStatusEl = document.querySelector<HTMLElement>("#import-status");
const importResultEl = document.querySelector<HTMLElement>("#import-result");
const statusEl = document.querySelector<HTMLElement>("#scan-status");
const summaryEl = document.querySelector<HTMLElement>("#scan-summary");
const sourceListEl = document.querySelector<HTMLElement>("#source-list");
const fileListEl = document.querySelector<HTMLElement>("#file-list");
const warningListEl = document.querySelector<HTMLElement>("#warning-list");
const refreshHistoryButton =
  document.querySelector<HTMLButtonElement>("#refresh-history-button");
const historyStatusEl = document.querySelector<HTMLElement>("#history-status");
const historyListEl = document.querySelector<HTMLElement>("#history-list");
const reportViewerStatusEl =
  document.querySelector<HTMLElement>("#report-viewer-status");
const reportViewerEl = document.querySelector<HTMLElement>("#report-viewer");
const quickPreviewPanelEl =
  document.querySelector<HTMLElement>("#quick-preview-panel");
const quickPreviewContentEl =
  document.querySelector<HTMLElement>("#quick-preview-content");
const closePreviewButton =
  document.querySelector<HTMLButtonElement>("#close-preview-button");

let locale: Locale = loadLocale();
let currentFiles: MediaFile[] = [];
let lastSources: CandidateSource[] = [];
let lastWarnings: string[] = [];
let lastTotalBytes = 0;
let typeFilter: TypeFilter = "all";
let dateFilter = "all";
let projectTemplate: ProjectTemplate = "standard";
let namingRule: NamingRule = "original";
let selectedPaths = new Set<string>();
let planByPath = new Map<string, ImportPlanItem>();
let metadataByPath = new Map<string, MediaMetadata>();
let thumbnailByPath = new Map<string, ThumbnailState>();
let latestPlan: ImportPlan | null = null;
let destinationRoot = "";
let activeJobId: string | null = null;
let latestImportProgress: ImportProgress | null = null;
let latestImportSummary: ImportSummary | null = null;
let importHistory: ImportHistoryResult | null = null;
let selectedReport: ImportSummary | null = null;
let selectedPreviewPath: string | null = null;
let previewErrorKey: MessageKey | null = null;
let planAnalyzeTimer: number | null = null;
let planAnalyzeRun = 0;
let thumbnailQueueTimer: number | null = null;
let thumbnailQueueRun = 0;
let thumbnailQueueRunning = false;
let thumbnailCacheStatus: ThumbnailCacheStatus | null = null;
let scanStatusKey: MessageKey = "readyToScan";
let scanStatusDetail = "";
let progressUnlisten: UnlistenFn | null = null;
let completeUnlisten: UnlistenFn | null = null;

function loadLocale(): Locale {
  const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
  return saved === "zh" ? "zh" : "en";
}

function t(key: MessageKey) {
  return messages[locale][key];
}

function setText(id: string, text: string) {
  const element = document.querySelector<HTMLElement>(`#${id}`);
  if (element) element.textContent = text;
}

function formatSize(sizeBytes: number) {
  if (sizeBytes < 1024) return `${sizeBytes} B`;

  const units = ["KB", "MB", "GB", "TB"];
  let size = sizeBytes / 1024;
  let unitIndex = 0;

  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }

  return `${size.toFixed(size >= 10 ? 1 : 2)} ${units[unitIndex]}`;
}

function formatDate(modifiedMs: number | null) {
  if (modifiedMs === null) return t("unknown");
  return new Date(modifiedMs).toLocaleString(locale === "zh" ? "zh-CN" : "en");
}

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character] ?? character,
  );
}

function shootDateForFile(file: MediaFile) {
  if (file.modified_ms === null) return t("unknownDate");
  return new Date(file.modified_ms).toISOString().slice(0, 10);
}

function stableDateForFile(file: MediaFile) {
  if (file.modified_ms === null) return "UnknownDate";
  return new Date(file.modified_ms).toISOString().slice(0, 10);
}

function sanitizeFileSegment(value: string) {
  return (
    value
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
      .trim()
      .replace(/^\.+|\.+$/g, "") || "media"
  );
}

function extensionSuffix(file: MediaFile) {
  return file.extension ? `.${file.extension.toLowerCase()}` : "";
}

function sequenceForFile(file: MediaFile) {
  const index = currentFiles.findIndex((item) => item.path === file.path);
  return String(index >= 0 ? index + 1 : 1).padStart(4, "0");
}

function projectNameForFileName() {
  return sanitizeFileSegment(projectNameInput?.value.trim() || "DJI_Import");
}

function targetNameForFile(file: MediaFile) {
  if (namingRule === "original") return file.name;

  const date = stableDateForFile(file);
  const sequence = sequenceForFile(file);
  const extension = extensionSuffix(file);

  if (namingRule === "date_sequence_original") {
    return sanitizeFileSegment(`${date}_${sequence}_${file.name}`);
  }

  return sanitizeFileSegment(`${projectNameForFileName()}_${date}_${sequence}${extension}`);
}

function formatTimestamp(timestampMs: number) {
  return new Date(timestampMs).toLocaleString(locale === "zh" ? "zh-CN" : "en");
}

function formatDuration(seconds: number | null | undefined) {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return "-";
  const totalSeconds = Math.round(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const rest = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${rest
      .toString()
      .padStart(2, "0")}`;
  }

  return `${minutes}:${rest.toString().padStart(2, "0")}`;
}

function metadataCell(file: MediaFile, key: "duration" | "resolution" | "fps" | "codec") {
  const metadata = metadataByPath.get(file.path);
  if (!metadata) return "-";
  if (metadata.error) return "Error";

  switch (key) {
    case "duration":
      return formatDuration(metadata.duration_seconds);
    case "resolution":
      return metadata.width && metadata.height ? `${metadata.width}x${metadata.height}` : "-";
    case "fps":
      return metadata.fps ? metadata.fps.toFixed(metadata.fps >= 100 ? 0 : 2) : "-";
    case "codec":
      return metadata.codec ? metadata.codec.toUpperCase() : "-";
  }
}

function thumbnailCell(file: MediaFile) {
  const thumbnail = thumbnailByPath.get(file.path);
  if (!thumbnail) {
    return `<button class="thumbnail-button" type="button" data-preview-path="${escapeHtml(
      file.path,
    )}" title="${escapeHtml(
      playableVideo(file) ? t("videoDecodeHint") : t("previewHint"),
    )}"><span class="thumbnail-placeholder">${t("previewNotGenerated")}</span></button>`;
  }

  if (thumbnail.url) {
    return `<button class="thumbnail-button" type="button" data-preview-path="${escapeHtml(
      file.path,
    )}" title="${t("thumbnailReady")}"><img class="thumbnail-preview" src="${escapeHtml(
      thumbnail.url,
    )}" alt="${escapeHtml(
      file.name,
    )}" loading="lazy" /></button>`;
  }

  const reason = thumbnail.error ?? t("previewUnavailable");
  return `<button class="thumbnail-button" type="button" data-preview-path="${escapeHtml(
    file.path,
  )}" title="${escapeHtml(reason)}"><span class="thumbnail-placeholder error" title="${escapeHtml(
    reason,
  )}">${t("previewUnavailable")}</span></button>`;
}

function previewStatusForFile(file: MediaFile) {
  const thumbnail = thumbnailByPath.get(file.path);
  if (thumbnail?.url) return t("thumbnailReady");
  if (thumbnail?.error) return thumbnail.error;
  if (playableVideo(file)) return t("videoDecodeHint");
  return t("previewHint");
}

function previewDiagnosticForFile(file: MediaFile) {
  const lines = [previewStatusForFile(file)];
  if (playableVideo(file)) {
    lines.push(t("videoDecodeHint"));
  }
  lines.push(t("previewFallback"));
  return Array.from(new Set(lines.filter(Boolean))).join(" ");
}

function thumbnailEligible(file: MediaFile) {
  return ["mp4", "mov", "lrf", "jpg", "jpeg", "dng"].includes(
    file.extension.toLowerCase(),
  );
}

function playableVideo(file: MediaFile) {
  return ["mp4", "mov"].includes(file.extension.toLowerCase());
}

function imagePreviewUrl(file: MediaFile) {
  const extension = file.extension.toLowerCase();
  const thumbnail = thumbnailByPath.get(file.path);
  if (thumbnail?.url) return thumbnail.url;
  if (["jpg", "jpeg", "png", "webp"].includes(extension)) {
    return convertFileSrc(file.path);
  }
  return null;
}

function renderPreviewMedia(file: MediaFile) {
  const thumbnail = thumbnailByPath.get(file.path);

  if (previewErrorKey) {
    const isVideo = playableVideo(file);
    return `<div class="quick-preview-empty error">
      <strong>${t(previewErrorKey)}</strong>
      ${isVideo ? `<span>${t("videoDecodeHint")}</span>` : ""}
      <span>${t("previewFallback")}</span>
    </div>`;
  }

  if (playableVideo(file)) {
    const poster = thumbnail?.url ? ` poster="${escapeHtml(thumbnail.url)}"` : "";
    return `
      <video
        class="quick-preview-video"
        data-preview-media="video"
        src="${escapeHtml(convertFileSrc(file.path))}"
        controls
        preload="metadata"
        playsinline
        ${poster}
      >
        ${t("videoUnsupported")}
      </video>
    `;
  }

  const previewUrl = imagePreviewUrl(file);
  if (previewUrl) {
    return `<img class="quick-preview-image" data-preview-media="image" src="${escapeHtml(previewUrl)}" alt="${escapeHtml(
      file.name,
    )}" />`;
  }

  return `<div class="quick-preview-empty">
    <strong>${t("previewNotAvailable")}</strong>
    <span>${escapeHtml(thumbnail?.error ?? t("previewHint"))}</span>
  </div>`;
}

function detailRow(label: string, value: string | null | undefined) {
  return `
    <dt>${label}</dt>
    <dd>${escapeHtml(value && value.length > 0 ? value : "-")}</dd>
  `;
}

function mediaKindLabel(file: MediaFile) {
  const kind = mediaKind(file);
  if (kind === "video") return t("video");
  if (kind === "photo") return t("photo");
  return t("sidecar");
}

function projectTemplateLabel(value: string = projectTemplate) {
  const labels: Record<ProjectTemplate, string> = {
    standard: t("templateStandard"),
    vlog: t("templateVlog"),
    ride: t("templateRide"),
    review: t("templateReview"),
    timelapse: t("templateTimelapse"),
  };
  return labels[(value as ProjectTemplate) || "standard"] ?? value;
}

function renderQuickPreview() {
  if (!quickPreviewPanelEl || !quickPreviewContentEl) return;

  const file = currentFiles.find((item) => item.path === selectedPreviewPath);
  if (!file) {
    quickPreviewPanelEl.hidden = true;
    quickPreviewContentEl.innerHTML = "";
    return;
  }

  const metadata = metadataByPath.get(file.path);
  const thumbnail = thumbnailByPath.get(file.path);
  const preview = renderPreviewMedia(file);

  quickPreviewContentEl.innerHTML = `
    <div class="quick-preview-media">${preview}</div>
    <div class="quick-preview-details">
      <div class="quick-preview-title-row">
        <strong>${escapeHtml(file.name)}</strong>
        <button class="button-secondary" type="button" data-open-preview-path="${escapeHtml(
          file.path,
        )}">${t("openFile")}</button>
      </div>
      <h3>${t("fileDetails")}</h3>
      <dl>
        ${detailRow(t("tableType"), `${mediaKindLabel(file)} · ${file.extension.toUpperCase()}`)}
        ${detailRow(t("importedName"), targetNameForFile(file))}
        ${detailRow(t("tableSize"), formatSize(file.size_bytes))}
        ${detailRow(t("tableModified"), formatDate(file.modified_ms))}
        ${detailRow(t("tableDuration"), metadataCell(file, "duration"))}
        ${detailRow(t("tableResolution"), metadataCell(file, "resolution"))}
        ${detailRow(t("tableFps"), metadataCell(file, "fps"))}
        ${detailRow(t("tableCodec"), metadataCell(file, "codec"))}
        ${detailRow(t("previewDiagnostics"), previewDiagnosticForFile(file))}
        ${detailRow(t("source"), file.path)}
        ${detailRow(
          t("metadata"),
          metadata?.error
            ? `Error: ${metadata.error}`
            : thumbnail?.cached
              ? t("cachedThumbnail")
              : null,
        )}
      </dl>
    </div>
  `;
  quickPreviewPanelEl.hidden = false;
}

function openQuickPreview(path: string) {
  selectedPreviewPath = path;
  previewErrorKey = null;
  renderQuickPreview();
}

function closeQuickPreview() {
  selectedPreviewPath = null;
  previewErrorKey = null;
  renderQuickPreview();
}

function handlePreviewMediaError(event: Event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;

  const mediaKind = target.dataset.previewMedia;
  if (mediaKind !== "video" && mediaKind !== "image") return;

  previewErrorKey = mediaKind === "video" ? "videoLoadFailed" : "imageLoadFailed";
  renderQuickPreview();
}

function mediaKind(file: MediaFile): TypeFilter {
  switch (file.extension.toLowerCase()) {
    case "mp4":
    case "mov":
      return "video";
    case "jpg":
    case "jpeg":
    case "dng":
      return "photo";
    default:
      return "sidecar";
  }
}

function fileDate(file: MediaFile) {
  if (file.modified_ms === null) return t("unknownDate");
  return new Date(file.modified_ms).toISOString().slice(0, 10);
}

function visibleFiles() {
  return currentFiles.filter((file) => {
    const typeMatches = typeFilter === "all" || mediaKind(file) === typeFilter;
    const dateMatches = dateFilter === "all" || fileDate(file) === dateFilter;
    return typeMatches && dateMatches;
  });
}

function sourceFolderText(count: number) {
  return locale === "zh"
    ? `${count}${t("sourceFolders")}`
    : `${count} ${t("sourceFolders")}`;
}

function fileCountText(count: number) {
  return locale === "zh"
    ? `${count}${t("filesSuffix")}`
    : `${count} ${t("filesSuffix")}`;
}

function setScanStatus(key: MessageKey, detail = "") {
  scanStatusKey = key;
  scanStatusDetail = detail;
  refreshScanStatus();
}

function refreshScanStatus() {
  if (!statusEl) return;
  statusEl.textContent = scanStatusDetail
    ? `${t(scanStatusKey)}: ${scanStatusDetail}`
    : t(scanStatusKey);
}

function setImportStatus(message: string) {
  if (importStatusEl) importStatusEl.textContent = message;
}

function selectedFiles() {
  return currentFiles.filter((file) => selectedPaths.has(file.path));
}

function setPlanSummary(message: string) {
  if (planSummaryEl) planSummaryEl.textContent = message;
}

function renderThumbnailCacheStatus() {
  if (!thumbnailCacheStatusEl) return;

  if (!thumbnailCacheStatus) {
    thumbnailCacheStatusEl.textContent = `${t("thumbnailCacheStatus")}: -`;
    return;
  }

  thumbnailCacheStatusEl.textContent = `${t("thumbnailCacheStatus")}: ${formatSize(
    thumbnailCacheStatus.total_bytes,
  )}, ${thumbnailCacheStatus.file_count} ${t("filesSuffix")}`;
  thumbnailCacheStatusEl.title = thumbnailCacheStatus.cache_dir;
}

async function loadThumbnailCacheStatus() {
  try {
    thumbnailCacheStatus = await invoke<ThumbnailCacheStatus>("thumbnail_cache_status");
    renderThumbnailCacheStatus();
  } catch (error) {
    thumbnailCacheStatus = null;
    if (thumbnailCacheStatusEl) {
      thumbnailCacheStatusEl.textContent = `${t("thumbnailCacheUnavailable")}: ${error}`;
    }
  }
}

function stopThumbnailQueue() {
  thumbnailQueueRun += 1;
  thumbnailQueueRunning = false;
  if (thumbnailQueueTimer !== null) {
    window.clearTimeout(thumbnailQueueTimer);
    thumbnailQueueTimer = null;
  }
}

async function clearThumbnailCache() {
  stopThumbnailQueue();
  if (clearThumbnailCacheButton) clearThumbnailCacheButton.disabled = true;
  if (generateThumbnailsButton) generateThumbnailsButton.disabled = true;
  if (metadataStatusEl) metadataStatusEl.textContent = t("clearingThumbnailCache");

  try {
    thumbnailCacheStatus = await invoke<ThumbnailCacheStatus>("clear_thumbnail_cache");
    thumbnailByPath = new Map();
    renderFiles(currentFiles);
    renderThumbnailCacheStatus();
    if (metadataStatusEl) metadataStatusEl.textContent = t("thumbnailCacheCleared");
    scheduleThumbnailQueue();
  } catch (error) {
    if (metadataStatusEl) {
      metadataStatusEl.textContent = `${t("thumbnailCacheUnavailable")}: ${error}`;
    }
  } finally {
    if (clearThumbnailCacheButton) clearThumbnailCacheButton.disabled = false;
    updateSelectionSummary();
  }
}

function updateScanSummary() {
  if (!summaryEl) return;

  summaryEl.innerHTML = `
    <span class="summary-metric"><strong>${currentFiles.length}</strong> ${t(
      "mediaFilesFound",
    )}</span>
    <span class="summary-metric">${formatSize(lastTotalBytes)}</span>
    <span class="summary-metric">${sourceFolderText(lastSources.length)}</span>
  `;
}

function updateSelectionSummary() {
  const files = selectedFiles();
  const selectedBytes = files.reduce((sum, file) => sum + file.size_bytes, 0);
  const visible = visibleFiles();
  const visibleBytes = visible.reduce((sum, file) => sum + file.size_bytes, 0);

  if (selectedSummaryEl) {
    selectedSummaryEl.textContent = `${files.length} ${t("selected")}, ${formatSize(
      selectedBytes,
    )}`;
  }

  if (selectAllInput) {
    selectAllInput.checked =
      currentFiles.length > 0 && selectedPaths.size === currentFiles.length;
    selectAllInput.indeterminate =
      selectedPaths.size > 0 && selectedPaths.size < currentFiles.length;
  }

  if (importButton) {
    importButton.disabled =
      files.length === 0 || destinationRoot.length === 0 || activeJobId !== null;
  }

  if (cancelImportButton) {
    cancelImportButton.disabled = activeJobId === null;
  }

  if (visibleSummaryEl) {
    visibleSummaryEl.textContent = `${visible.length} ${t("visible")}, ${formatSize(
      visibleBytes,
    )}`;
  }

  if (selectVisibleButton) {
    selectVisibleButton.disabled = visible.length === 0 || activeJobId !== null;
  }

  if (clearVisibleButton) {
    clearVisibleButton.disabled = visible.length === 0 || activeJobId !== null;
  }

  if (analyzeMetadataButton) {
    analyzeMetadataButton.disabled = visible.length === 0 || activeJobId !== null;
  }

  if (generateThumbnailsButton) {
    generateThumbnailsButton.disabled =
      visible.length === 0 || activeJobId !== null || thumbnailQueueRunning;
  }

  if (clearThumbnailCacheButton) {
    clearThumbnailCacheButton.disabled = activeJobId !== null || thumbnailQueueRunning;
  }
}

function badgeForPlan(file: MediaFile) {
  const item = planByPath.get(file.path);
  if (!item) return `<span class="plan-badge unknown">${t("unchecked")}</span>`;

  const labelByStatus = {
    ready: t("ready"),
    duplicate: t("duplicate"),
    conflict: t("rename"),
    missing: t("missing"),
  };

  const label = labelByStatus[item.status] ?? item.status;
  return `<span class="plan-badge ${item.status}" title="${escapeHtml(
    item.message,
  )}">${escapeHtml(label)}</span>`;
}

function renderOutcomeList(title: string, outcomes: ImportOutcome[]) {
  if (outcomes.length === 0) return "";

  return `
    <section class="outcome-group">
      <h3>${title} (${outcomes.length})</h3>
      <ul>
        ${outcomes
          .slice(0, 20)
          .map(
            (outcome) => `
              <li>
                <strong>${escapeHtml(outcome.name)}</strong>
                <span>${escapeHtml(outcome.message)}</span>
                ${
                  outcome.destination
                    ? `<small>${escapeHtml(outcome.destination)}</small>`
                    : `<small>${escapeHtml(outcome.source)}</small>`
                }
              </li>
            `,
          )
          .join("")}
      </ul>
      ${
        outcomes.length > 20
          ? `<small>${outcomes.length - 20} ${t("moreInReport")}</small>`
          : ""
      }
    </section>
  `;
}

function renderSources(sources: CandidateSource[]) {
  if (!sourceListEl) return;

  if (sources.length === 0) {
    sourceListEl.innerHTML = `<li>${t("noSources")}</li>`;
    return;
  }

  sourceListEl.innerHTML = sources
    .map(
      (source) => `
        <li>
          <strong>${escapeHtml(source.drive)}</strong>
          <span>${fileCountText(source.media_count)}</span>
          <small>${escapeHtml(source.path)}</small>
        </li>
      `,
    )
    .join("");
}

function renderFiles(files: MediaFile[]) {
  if (!fileListEl) return;

  const visible = visibleFiles();

  if (files.length === 0) {
    fileListEl.innerHTML = `<tr class="empty-row"><td colspan="13">${t(
      "noFiles",
    )}</td></tr>`;
    return;
  }

  if (visible.length === 0) {
    fileListEl.innerHTML = `<tr class="empty-row"><td colspan="13">${t(
      "noFilesToCheck",
    )}</td></tr>`;
    return;
  }

  fileListEl.innerHTML = visible
    .slice(0, 300)
    .map(
      (file) => `
        <tr>
          <td>
            <input
              class="file-select"
              type="checkbox"
              aria-label="${t("tableSelect")} ${escapeHtml(file.name)}"
              data-path="${escapeHtml(file.path)}"
              ${selectedPaths.has(file.path) ? "checked" : ""}
            />
          </td>
          <td>${badgeForPlan(file)}</td>
          <td>${thumbnailCell(file)}</td>
          <td class="target-name-cell" title="${escapeHtml(targetNameForFile(file))}">
            ${escapeHtml(targetNameForFile(file))}
          </td>
          <td>
            <button class="file-name-button" type="button" data-preview-path="${escapeHtml(
              file.path,
            )}">${escapeHtml(file.name)}</button>
          </td>
          <td>${escapeHtml(file.extension.toUpperCase())}</td>
          <td>${formatSize(file.size_bytes)}</td>
          <td>${formatDate(file.modified_ms)}</td>
          <td>${escapeHtml(metadataCell(file, "duration"))}</td>
          <td>${escapeHtml(metadataCell(file, "resolution"))}</td>
          <td>${escapeHtml(metadataCell(file, "fps"))}</td>
          <td>${escapeHtml(metadataCell(file, "codec"))}</td>
          <td title="${escapeHtml(file.path)}">${escapeHtml(file.path)}</td>
        </tr>
      `,
    )
    .join("");
}

function renderDateFilterOptions() {
  if (!dateFilterSelect) return;

  const dates = Array.from(new Set(currentFiles.map(fileDate))).sort();
  const currentDate = dates.includes(dateFilter) ? dateFilter : "all";
  dateFilter = currentDate;

  dateFilterSelect.innerHTML = [
    `<option value="all">${t("allDates")}</option>`,
    ...dates.map((date) => `<option value="${escapeHtml(date)}">${escapeHtml(date)}</option>`),
  ].join("");
  dateFilterSelect.value = currentDate;
}

function updateFilterLabels() {
  setText("project-template-label", t("projectTemplate"));
  setText("naming-rule-label", t("namingRule"));
  setText("type-filter-label", t("typeFilter"));
  setText("date-filter-label", t("dateFilter"));
  if (selectVisibleButton) selectVisibleButton.textContent = t("selectVisible");
  if (clearVisibleButton) clearVisibleButton.textContent = t("clearVisible");
  if (analyzeMetadataButton) analyzeMetadataButton.textContent = t("analyzeMetadata");
  if (generateThumbnailsButton) {
    generateThumbnailsButton.textContent = t("generateThumbnails");
  }
  if (clearThumbnailCacheButton) {
    clearThumbnailCacheButton.textContent = t("clearThumbnailCache");
  }
  renderThumbnailCacheStatus();

  if (projectTemplateSelect) {
    const options = {
      standard: t("templateStandard"),
      vlog: t("templateVlog"),
      ride: t("templateRide"),
      review: t("templateReview"),
      timelapse: t("templateTimelapse"),
    };

    Array.from(projectTemplateSelect.options).forEach((option) => {
      option.textContent = options[option.value as ProjectTemplate] ?? option.value;
    });
    projectTemplateSelect.value = projectTemplate;
  }

  if (namingRuleSelect) {
    const options = {
      original: t("namingOriginal"),
      date_sequence_original: t("namingDateSequenceOriginal"),
      project_date_sequence: t("namingProjectDateSequence"),
    };

    Array.from(namingRuleSelect.options).forEach((option) => {
      option.textContent = options[option.value as NamingRule] ?? option.value;
    });
    namingRuleSelect.value = namingRule;
  }

  if (typeFilterSelect) {
    const options = {
      all: t("allTypes"),
      video: t("video"),
      photo: t("photo"),
      sidecar: t("sidecar"),
    };

    Array.from(typeFilterSelect.options).forEach((option) => {
      option.textContent = options[option.value as TypeFilter] ?? option.value;
    });
    typeFilterSelect.value = typeFilter;
  }

  renderDateFilterOptions();
}

function renderWarnings(warnings: string[]) {
  if (!warningListEl) return;

  if (warnings.length === 0) {
    warningListEl.innerHTML = `<li>${t("noWarnings")}</li>`;
    return;
  }

  warningListEl.innerHTML = warnings
    .map((warning) => `<li>${escapeHtml(warning)}</li>`)
    .join("");
}

function renderHistory() {
  if (!historyListEl) return;

  if (!importHistory) {
    historyListEl.innerHTML = "";
    if (historyStatusEl) historyStatusEl.textContent = t("historyNotLoaded");
    return;
  }

  if (historyStatusEl) {
    historyStatusEl.textContent =
      importHistory.entries.length === 0
        ? t("noHistory")
        : `${importHistory.entries.length} ${t("historyLoaded")}`;
  }

  if (importHistory.entries.length === 0) {
    historyListEl.innerHTML = `<li>${t("noHistory")}</li>`;
    return;
  }

  historyListEl.innerHTML = [...importHistory.entries]
    .reverse()
    .slice(0, 12)
    .map(
      (entry) => `
        <li>
          <strong>${escapeHtml(formatTimestamp(entry.finished_ms))}</strong>
          <span>${entry.copied_files} ${t("copied")}, ${entry.skipped_files} ${t(
            "skipped",
          )}, ${entry.failed_files} ${t("failed")}, ${entry.cancelled_files} ${t(
            "cancelled",
          )}</span>
          <small>${escapeHtml(entry.project_dir)}</small>
          <div class="history-actions">
            ${
              entry.report_json_path
                ? `<button type="button" data-report-path="${escapeHtml(
                    entry.report_json_path,
                  )}">${t("viewDetails")}</button>`
                : ""
            }
            <button type="button" data-open-path="${escapeHtml(entry.project_dir)}">${t(
              "openProject",
            )}</button>
            ${
              entry.report_text_path
                ? `<button type="button" data-open-path="${escapeHtml(
                    entry.report_text_path,
                  )}">${t("openReport")}</button>`
                : ""
            }
          </div>
        </li>
      `,
    )
    .join("");
}

function metadataSummary(metadata: MediaMetadata | null) {
  if (!metadata) return "";
  if (metadata.error) return `Error: ${metadata.error}`;

  const parts = [
    metadata.duration_seconds ? formatDuration(metadata.duration_seconds) : "",
    metadata.width && metadata.height ? `${metadata.width}x${metadata.height}` : "",
    metadata.fps ? `${metadata.fps.toFixed(metadata.fps >= 100 ? 0 : 2)} fps` : "",
    metadata.codec ? metadata.codec.toUpperCase() : "",
  ].filter(Boolean);

  return parts.join(" · ");
}

function renderReportViewer() {
  if (!reportViewerEl) return;

  if (!selectedReport) {
    reportViewerEl.innerHTML = "";
    if (reportViewerStatusEl) reportViewerStatusEl.textContent = t("selectHistoryItem");
    return;
  }

  const summary = selectedReport;
  if (reportViewerStatusEl) {
    reportViewerStatusEl.textContent = `${formatTimestamp(summary.finished_ms)} · ${summary.total_files} ${t(
      "filesSuffix",
    )}`;
  }

  reportViewerEl.innerHTML = `
    <section class="report-summary">
      <strong>${escapeHtml(summary.project_dir)}</strong>
      <span>${t("projectTemplate")}: ${escapeHtml(
        projectTemplateLabel(summary.project_template ?? "standard"),
      )}</span>
      <span>${formatSize(summary.completed_bytes)} ${t("verifiedBySize")}</span>
      <span>${t("copiedCount")}: ${summary.copied_files} · ${t("skippedCount")}: ${
        summary.skipped_files
      } · ${t("failedCount")}: ${summary.failed_files} · ${t("cancelledCount")}: ${
        summary.cancelled_files
      }</span>
    </section>
    <ul class="report-file-list">
      ${summary.outcomes
        .map((outcome) => {
          const metadata = metadataSummary(outcome.metadata);
          return `
            <li class="${escapeHtml(outcome.status)}">
              <strong>${escapeHtml(outcome.name)}</strong>
              <span>${escapeHtml(outcome.status)} · ${escapeHtml(outcome.message)}</span>
              ${
                outcome.original_name && outcome.original_name !== outcome.name
                  ? `<small>${t("originalName")}: ${escapeHtml(
                      outcome.original_name,
                    )}</small>`
                  : ""
              }
              <small>${t("source")}: ${escapeHtml(outcome.source)}</small>
              ${
                outcome.destination
                  ? `<small>${t("destination")}: ${escapeHtml(outcome.destination)}</small>`
                  : ""
              }
              ${metadata ? `<small>${t("metadata")}: ${escapeHtml(metadata)}</small>` : ""}
            </li>
          `;
        })
        .join("")}
    </ul>
  `;
}

async function loadImportHistory() {
  if (historyStatusEl) historyStatusEl.textContent = t("loadingHistory");

  try {
    importHistory = await invoke<ImportHistoryResult>("load_import_history");
    renderHistory();
  } catch (error) {
    importHistory = null;
    if (historyStatusEl) {
      historyStatusEl.textContent = `${t("historyLoadFailed")}: ${error}`;
    }
    if (historyListEl) historyListEl.innerHTML = "";
  }
}

async function loadImportReport(path: string) {
  if (reportViewerStatusEl) reportViewerStatusEl.textContent = t("loadingReport");

  try {
    selectedReport = await invoke<ImportSummary>("load_import_report", {
      request: { path },
    });
    renderReportViewer();
  } catch (error) {
    selectedReport = null;
    if (reportViewerStatusEl) {
      reportViewerStatusEl.textContent = `${t("reportLoadFailed")}: ${error}`;
    }
    if (reportViewerEl) reportViewerEl.innerHTML = "";
  }
}


function refreshPlanSummary() {
  if (latestPlan) {
    setPlanSummary(
      locale === "zh"
        ? `${latestPlan.ready_files} 可复制，${latestPlan.duplicate_files} 重复，${latestPlan.conflict_files} 改名，${latestPlan.missing_files} 缺失`
        : `${latestPlan.ready_files} ready, ${latestPlan.duplicate_files} duplicates, ${latestPlan.conflict_files} renamed, ${latestPlan.missing_files} missing`,
    );
    return;
  }

  if (currentFiles.length === 0) {
    setPlanSummary(t("noFilesToCheck"));
  } else if (!destinationRoot) {
    setPlanSummary(t("enterDestination"));
  }
}

function renderScanResult(result: ScanResult) {
  const totalBytes = result.files.reduce((sum, file) => sum + file.size_bytes, 0);

  currentFiles = result.files;
  lastSources = result.sources;
  lastWarnings = result.warnings;
  lastTotalBytes = totalBytes;
  selectedPaths = new Set(result.files.map((file) => file.path));
  planByPath = new Map();
  metadataByPath = new Map();
  thumbnailByPath = new Map();
  latestPlan = null;
  selectedPreviewPath = null;
  previewErrorKey = null;
  stopThumbnailQueue();

  updateScanSummary();
  renderDateFilterOptions();
  renderSources(result.sources);
  renderFiles(result.files);
  renderWarnings(result.warnings);
  renderQuickPreview();
  updateSelectionSummary();
  schedulePlanAnalysis();
  scheduleThumbnailQueue();
}

async function scanMediaDrives() {
  if (!scanButton) return;

  scanButton.disabled = true;
  setScanStatus("scanning");

  try {
    const result = await invoke<ScanResult>("scan_media_drives");
    renderScanResult(result);
    setScanStatus("scanComplete");
  } catch (error) {
    setScanStatus("scanFailed", String(error));
  } finally {
    scanButton.disabled = false;
  }
}

function importFilesFrom(files: MediaFile[]): ImportFileRequest[] {
  return files.map((file) => ({
    name: file.name,
    target_name: targetNameForFile(file),
    extension: file.extension,
    size_bytes: file.size_bytes,
    path: file.path,
    shoot_date: shootDateForFile(file),
    metadata: metadataByPath.get(file.path) ?? null,
  }));
}

function thumbnailRequestFromFiles(files: MediaFile[]): ThumbnailRequest {
  return {
    files: files.filter(thumbnailEligible).map((file) => ({
      path: file.path,
      extension: file.extension,
      size_bytes: file.size_bytes,
      modified_ms: file.modified_ms,
    })),
  };
}

function thumbnailCandidates(files: MediaFile[]) {
  return files.filter(
    (file) => thumbnailEligible(file) && !thumbnailByPath.has(file.path),
  );
}

async function generateThumbnailsForFiles(files: MediaFile[]) {
  const request = thumbnailRequestFromFiles(files);
  if (request.files.length === 0) {
    return { items: [], warnings: [] } satisfies ThumbnailResult;
  }

  const result = await invoke<ThumbnailResult>("generate_thumbnails", {
    request,
  });

  result.items.forEach((item) => {
    thumbnailByPath.set(item.source, {
      url: item.thumbnail_path ? convertFileSrc(item.thumbnail_path) : null,
      cached: item.cached,
      error: item.error,
    });
  });

  return result;
}

function importRequestFromFiles(files: MediaFile[]): ImportRequest {
  return {
    destination_root: destinationRoot,
    project_name: projectNameInput?.value.trim() ?? "",
    project_template: projectTemplate,
    files: importFilesFrom(files),
  };
}

function importRequestFromSelection(): ImportRequest {
  return importRequestFromFiles(selectedFiles());
}

function setDestinationRoot(path: string) {
  destinationRoot = path.trim();
  if (destinationRootInput) {
    destinationRootInput.value = destinationRoot;
  }
  latestPlan = null;
  updateSelectionSummary();
  schedulePlanAnalysis();
}

async function chooseDestinationFolder() {
  try {
    const selected = await open({
      directory: true,
      multiple: false,
      title: t("destinationFolder"),
    });

    if (typeof selected === "string") {
      setDestinationRoot(selected);
    }
  } catch (error) {
    setPlanSummary(`${t("folderPickerUnavailable")}: ${error}`);
  }
}

function schedulePlanAnalysis() {
  if (planAnalyzeTimer !== null) {
    window.clearTimeout(planAnalyzeTimer);
  }

  planAnalyzeTimer = window.setTimeout(analyzeImportPlan, 350);
}

async function analyzeImportPlan() {
  planAnalyzeTimer = null;

  if (currentFiles.length === 0) {
    planByPath = new Map();
    latestPlan = null;
    setPlanSummary(t("noFilesToCheck"));
    renderFiles(currentFiles);
    return;
  }

  if (!destinationRoot) {
    planByPath = new Map();
    latestPlan = null;
    setPlanSummary(t("enterDestination"));
    renderFiles(currentFiles);
    return;
  }

  const runId = ++planAnalyzeRun;
  setPlanSummary(t("checkingDestination"));

  try {
    const plan = await invoke<ImportPlan>("analyze_import_plan", {
      request: importRequestFromFiles(currentFiles),
    });

    if (runId !== planAnalyzeRun) return;

    latestPlan = plan;
    planByPath = new Map(plan.items.map((item) => [item.source, item]));
    refreshPlanSummary();
    renderFiles(currentFiles);
  } catch (error) {
    if (runId !== planAnalyzeRun) return;

    latestPlan = null;
    planByPath = new Map();
    setPlanSummary(`${t("duplicateCheckUnavailable")}: ${error}`);
    renderFiles(currentFiles);
  }
}

async function analyzeVisibleMetadata() {
  const files = visibleFiles();
  if (files.length === 0) return;

  if (metadataStatusEl) metadataStatusEl.textContent = t("analyzingMetadata");
  if (analyzeMetadataButton) analyzeMetadataButton.disabled = true;

  try {
    const result = await invoke<MetadataResult>("analyze_media_metadata", {
      request: { paths: files.map((file) => file.path) },
    });

    result.items.forEach((item) => metadataByPath.set(item.path, item));
    renderFiles(currentFiles);

    const warningText =
      result.warnings.length > 0 ? ` (${result.warnings.length} warnings)` : "";
    if (metadataStatusEl) {
      metadataStatusEl.textContent = `${result.items.length} ${t(
        "metadataAnalyzed",
      )}${warningText}`;
    }
  } catch (error) {
    if (metadataStatusEl) {
      metadataStatusEl.textContent = `${t("metadataAnalyzeFailed")}: ${error}`;
    }
  } finally {
    if (analyzeMetadataButton) analyzeMetadataButton.disabled = false;
    updateSelectionSummary();
  }
}

async function generateVisibleThumbnails() {
  stopThumbnailQueue();

  const files = thumbnailCandidates(visibleFiles());
  if (files.length === 0) {
    if (metadataStatusEl) metadataStatusEl.textContent = t("noFilesToCheck");
    return;
  }

  if (metadataStatusEl) metadataStatusEl.textContent = t("generatingThumbnails");
  if (generateThumbnailsButton) generateThumbnailsButton.disabled = true;

  try {
    const result = await generateThumbnailsForFiles(files);
    renderFiles(currentFiles);

    const warningText =
      result.warnings.length > 0 ? ` (${result.warnings.length} warnings)` : "";
    if (metadataStatusEl) {
      metadataStatusEl.textContent = `${result.items.length} ${t(
        "thumbnailsGenerated",
      )}${warningText}`;
    }
    void loadThumbnailCacheStatus();
  } catch (error) {
    if (metadataStatusEl) {
      metadataStatusEl.textContent = `${t("thumbnailGenerateFailed")}: ${error}`;
    }
  } finally {
    if (generateThumbnailsButton) generateThumbnailsButton.disabled = false;
  }
}

function scheduleThumbnailQueue() {
  if (thumbnailQueueTimer !== null) {
    window.clearTimeout(thumbnailQueueTimer);
  }

  thumbnailQueueTimer = window.setTimeout(() => {
    void runThumbnailQueue();
  }, 450);
}

async function runThumbnailQueue() {
  thumbnailQueueTimer = null;

  if (thumbnailQueueRunning || currentFiles.length === 0) return;

  const runId = ++thumbnailQueueRun;
  const queue = thumbnailCandidates(visibleFiles()).slice(0, 48);
  if (queue.length === 0) return;

  thumbnailQueueRunning = true;
  if (metadataStatusEl) {
    metadataStatusEl.textContent = `${t("thumbnailQueueRunning")} 0/${queue.length}`;
  }
  updateSelectionSummary();

  let processed = 0;
  let warnings = 0;

  try {
    for (let index = 0; index < queue.length; index += 12) {
      if (runId !== thumbnailQueueRun) {
        thumbnailQueueRunning = false;
        updateSelectionSummary();
        return;
      }

      const batch = queue.slice(index, index + 12);
      const result = await generateThumbnailsForFiles(batch);
      processed += result.items.length;
      warnings += result.warnings.length;
      renderFiles(currentFiles);

      if (metadataStatusEl) {
        metadataStatusEl.textContent = `${t("thumbnailQueueRunning")} ${processed}/${
          queue.length
        }`;
      }
    }

    if (metadataStatusEl) {
      const warningText = warnings > 0 ? ` (${warnings} warnings)` : "";
      metadataStatusEl.textContent = `${processed} ${t(
        "thumbnailQueueComplete",
      )}${warningText}`;
    }
    void loadThumbnailCacheStatus();
  } catch (error) {
    if (metadataStatusEl) {
      metadataStatusEl.textContent = `${t("thumbnailGenerateFailed")}: ${error}`;
    }
  } finally {
    if (runId === thumbnailQueueRun) {
      thumbnailQueueRunning = false;
      updateSelectionSummary();
    }
  }
}

function localizedProgressMessage(message: string) {
  if (locale === "en") return message;
  if (message.startsWith("Importing ")) return `正在导入 ${message.slice(10)}`;
  if (message.startsWith("Copied ")) return `已复制 ${message.slice(7)}`;
  if (message.startsWith("Skipped existing ")) {
    return `已跳过已存在文件 ${message.slice(17)}`;
  }
  if (message === "Import cancelled") return t("importCancelled");
  return message;
}

function updateImportProgress(progress: ImportProgress) {
  if (progress.job_id !== activeJobId) return;

  latestImportProgress = progress;
  const completedFiles =
    progress.copied_files + progress.skipped_files + progress.failed_files;
  const percent =
    progress.total_files === 0
      ? 0
      : Math.round((completedFiles / progress.total_files) * 100);

  if (importProgressEl) importProgressEl.value = percent;
  setImportStatus(
    `${localizedProgressMessage(progress.message)} (${completedFiles}/${progress.total_files}, ${formatSize(
      progress.completed_bytes,
    )} ${t("of")} ${formatSize(progress.total_bytes)})`,
  );
}

function setCompleteImportStatus(summary: ImportSummary) {
  setImportStatus(
    `${t("importComplete")}: ${summary.copied_files} ${t("copied")}, ${summary.skipped_files} ${t("skipped")}, ${summary.failed_files} ${t("failed")}, ${summary.cancelled_files} ${t("cancelled")}`,
  );
}

function confirmationMessage(preflight: ImportPreflight) {
  const lines = [
    t("importConfirmationIntro"),
    "",
    `${t("destination")}: ${preflight.plan.project_dir}`,
    `${t("selectedFiles")}: ${preflight.selected_files}`,
    `${t("selectedSize")}: ${formatSize(preflight.selected_bytes)}`,
    `${t("willCopy")}: ${formatSize(preflight.bytes_to_copy)}`,
    `${t("availableSpace")}: ${
      preflight.available_bytes === null
        ? t("unknownSpace")
        : formatSize(preflight.available_bytes)
    }`,
    "",
    `${t("readyCount")}: ${preflight.plan.ready_files}`,
    `${t("duplicateCount")}: ${preflight.plan.duplicate_files}`,
    `${t("renameCount")}: ${preflight.plan.conflict_files}`,
    `${t("missingCount")}: ${preflight.plan.missing_files}`,
  ];

  if (preflight.warnings.length > 0) {
    lines.push("", `${t("warningsLabel")}:`, ...preflight.warnings);
  }

  return lines.join("\n");
}

function renderImportSummary(summary: ImportSummary, force = false) {
  if (!force && summary.job_id !== activeJobId) return;

  latestImportSummary = summary;
  activeJobId = null;
  latestImportProgress = null;
  updateSelectionSummary();

  if (importProgressEl) importProgressEl.value = 100;
  setCompleteImportStatus(summary);

  if (!importResultEl) return;

  const failed = summary.outcomes.filter((outcome) => outcome.status === "failed");
  const copied = summary.outcomes.filter((outcome) => outcome.status === "copied");
  const skipped = summary.outcomes.filter((outcome) => outcome.status === "skipped");
  const cancelled = summary.outcomes.filter(
    (outcome) => outcome.status === "cancelled",
  );
  importResultEl.innerHTML = `
    <section class="result-summary">
      <strong>${escapeHtml(summary.project_dir)}</strong>
      <span>${t("projectTemplate")}: ${escapeHtml(
        projectTemplateLabel(summary.project_template ?? "standard"),
      )}</span>
      <span>${formatSize(summary.completed_bytes)} ${t("verifiedBySize")}</span>
      <span>${escapeHtml(formatTimestamp(summary.finished_ms))}</span>
      ${
        summary.report_json_path
          ? `<span>${t("jsonReport")}: ${escapeHtml(summary.report_json_path)}</span>`
          : ""
      }
      ${
        summary.report_text_path
          ? `<span>${t("textReport")}: ${escapeHtml(summary.report_text_path)}</span>`
          : ""
      }
      ${
        summary.history_path
          ? `<span>${t("history")}: ${escapeHtml(summary.history_path)}</span>`
          : ""
      }
    </section>
    ${
      summary.report_errors.length === 0
        ? ""
        : `<section class="outcome-group warning">
            <h3>${t("reportWarnings")}</h3>
            <ul>${summary.report_errors
              .map((error) => `<li>${escapeHtml(error)}</li>`)
              .join("")}</ul>
          </section>`
    }
    ${renderOutcomeList(t("failedTitle"), failed)}
    ${renderOutcomeList(t("cancelledTitle"), cancelled)}
    ${renderOutcomeList(t("skippedTitle"), skipped)}
    ${renderOutcomeList(t("copiedTitle"), copied)}
  `;

  void loadImportHistory();
}

async function bindImportEvents() {
  progressUnlisten?.();
  completeUnlisten?.();

  progressUnlisten = await listen<ImportProgress>(
    "import-progress",
    (event) => updateImportProgress(event.payload),
  );
  completeUnlisten = await listen<ImportSummary>("import-complete", (event) =>
    renderImportSummary(event.payload),
  );
}

async function startImport() {
  if (!destinationRoot) {
    setImportStatus(t("chooseDestinationFirst"));
    return;
  }

  const request = importRequestFromSelection();
  if (request.files.length === 0) {
    setImportStatus(t("selectFileFirst"));
    return;
  }

  if (importButton) importButton.disabled = true;
  if (importProgressEl) importProgressEl.value = 0;
  if (importResultEl) importResultEl.innerHTML = "";

  try {
    const preflight = await invoke<ImportPreflight>("preflight_import", {
      request,
    });

    if (!preflight.enough_space) {
      const available =
        preflight.available_bytes === null
          ? t("unknownSpace")
          : formatSize(preflight.available_bytes);
      setImportStatus(
        `${t("notEnoughSpace")}: ${available} ${t("availableSpace")}, ${formatSize(
          preflight.bytes_to_copy,
        )} ${t("willCopy")}`,
      );
      activeJobId = null;
      updateSelectionSummary();
      return;
    }

    const confirmed = await confirmDialog(confirmationMessage(preflight), {
      title: t("importConfirmationTitle"),
      kind: preflight.warnings.length > 0 ? "warning" : "info",
    });

    if (!confirmed) {
      setImportStatus(t("importCancelled"));
      activeJobId = null;
      updateSelectionSummary();
      return;
    }

    await bindImportEvents();
    activeJobId = await invoke<string>("start_import_task", { request });
    latestImportSummary = null;
    setImportStatus(`${t("importTaskStarted")}: ${activeJobId}`);
    updateSelectionSummary();
  } catch (error) {
    activeJobId = null;
    setImportStatus(`${t("preflightFailed")}: ${error}`);
    updateSelectionSummary();
  }
}

async function openHistoryPath(path: string) {
  try {
    await openPath(path);
  } catch (error) {
    if (historyStatusEl) {
      historyStatusEl.textContent = `${t("openFailed")}: ${error}`;
    }
  }
}

async function cancelImport() {
  if (!activeJobId) return;

  const jobId = activeJobId;
  if (cancelImportButton) cancelImportButton.disabled = true;
  setImportStatus(t("cancellingImport"));

  try {
    await invoke("cancel_import_task", { jobId });
  } catch (error) {
    setImportStatus(`${t("cancelFailed")}: ${error}`);
    updateSelectionSummary();
  }
}

function applyTranslations() {
  document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
  if (languageSelect) languageSelect.value = locale;

  setText("app-title", t("appTitle"));
  setText("language-label", t("language"));
  if (scanButton) scanButton.textContent = t("scanDrives");
  setText("import-setup-title", t("importSetup"));
  setText("project-name-label", t("projectName"));
  setText("project-template-label", t("projectTemplate"));
  setText("naming-rule-label", t("namingRule"));
  setText("destination-root-label", t("destinationFolder"));
  if (chooseDestinationButton) chooseDestinationButton.textContent = t("browse");
  setText("select-all-label", t("selectAll"));
  if (importButton) importButton.textContent = t("startImport");
  if (cancelImportButton) cancelImportButton.textContent = t("cancelImport");
  setText("detected-sources-title", t("detectedSources"));
  setText("warnings-title", t("warnings"));
  setText("history-title", t("importHistory"));
  setText("report-viewer-title", t("reportDetails"));
  setText("quick-preview-title", t("quickPreview"));
  if (closePreviewButton) closePreviewButton.textContent = t("closePreview");
  if (refreshHistoryButton) refreshHistoryButton.textContent = t("refresh");
  setText("media-files-title", t("mediaFiles"));
  setText("table-select-heading", t("tableSelect"));
  setText("table-plan-heading", t("tablePlan"));
  setText("table-preview-heading", t("tablePreview"));
  setText("table-import-as-heading", t("tableImportAs"));
  setText("table-name-heading", t("tableName"));
  setText("table-type-heading", t("tableType"));
  setText("table-size-heading", t("tableSize"));
  setText("table-modified-heading", t("tableModified"));
  setText("table-duration-heading", t("tableDuration"));
  setText("table-resolution-heading", t("tableResolution"));
  setText("table-fps-heading", t("tableFps"));
  setText("table-codec-heading", t("tableCodec"));
  setText("table-path-heading", t("tablePath"));
  updateFilterLabels();

  refreshScanStatus();
  updateScanSummary();
  updateSelectionSummary();
  refreshPlanSummary();
  renderSources(lastSources);
  renderDateFilterOptions();
  renderFiles(currentFiles);
  renderWarnings(lastWarnings);
  renderHistory();
  renderReportViewer();
  renderQuickPreview();

  if (latestImportSummary) {
    renderImportSummary(latestImportSummary, true);
  } else if (latestImportProgress) {
    updateImportProgress(latestImportProgress);
  } else {
    setImportStatus(t("importTaskIdle"));
  }

  if (metadataStatusEl && metadataByPath.size === 0) {
    metadataStatusEl.textContent = t("metadataNotAnalyzed");
  }
}

window.addEventListener("DOMContentLoaded", () => {
  applyTranslations();
  refreshPlanSummary();
  void loadThumbnailCacheStatus();

  scanButton?.addEventListener("click", scanMediaDrives);
  importButton?.addEventListener("click", startImport);
  cancelImportButton?.addEventListener("click", cancelImport);
  chooseDestinationButton?.addEventListener("click", chooseDestinationFolder);
  refreshHistoryButton?.addEventListener("click", loadImportHistory);
  languageSelect?.addEventListener("change", () => {
    locale = languageSelect.value === "zh" ? "zh" : "en";
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, locale);
    applyTranslations();
  });
  destinationRootInput?.addEventListener("input", () => {
    setDestinationRoot(destinationRootInput.value);
  });
  projectNameInput?.addEventListener("input", () => {
    latestPlan = null;
    renderFiles(currentFiles);
    schedulePlanAnalysis();
  });
  projectTemplateSelect?.addEventListener("change", () => {
    projectTemplate = (projectTemplateSelect.value as ProjectTemplate) ?? "standard";
    latestPlan = null;
    schedulePlanAnalysis();
  });
  namingRuleSelect?.addEventListener("change", () => {
    namingRule = (namingRuleSelect.value as NamingRule) ?? "original";
    latestPlan = null;
    renderFiles(currentFiles);
    schedulePlanAnalysis();
  });
  selectAllInput?.addEventListener("change", () => {
    selectedPaths = selectAllInput.checked
      ? new Set(currentFiles.map((file) => file.path))
      : new Set();
    renderFiles(currentFiles);
    updateSelectionSummary();
  });
  typeFilterSelect?.addEventListener("change", () => {
    typeFilter = (typeFilterSelect.value as TypeFilter) ?? "all";
    renderFiles(currentFiles);
    updateSelectionSummary();
    scheduleThumbnailQueue();
  });
  dateFilterSelect?.addEventListener("change", () => {
    dateFilter = dateFilterSelect.value;
    renderFiles(currentFiles);
    updateSelectionSummary();
    scheduleThumbnailQueue();
  });
  selectVisibleButton?.addEventListener("click", () => {
    visibleFiles().forEach((file) => selectedPaths.add(file.path));
    renderFiles(currentFiles);
    updateSelectionSummary();
  });
  clearVisibleButton?.addEventListener("click", () => {
    visibleFiles().forEach((file) => selectedPaths.delete(file.path));
    renderFiles(currentFiles);
    updateSelectionSummary();
  });
  analyzeMetadataButton?.addEventListener("click", analyzeVisibleMetadata);
  generateThumbnailsButton?.addEventListener("click", generateVisibleThumbnails);
  clearThumbnailCacheButton?.addEventListener("click", clearThumbnailCache);
  closePreviewButton?.addEventListener("click", closeQuickPreview);
  quickPreviewContentEl?.addEventListener("error", handlePreviewMediaError, true);
  quickPreviewPanelEl?.addEventListener("click", (event) => {
    if (event.target === quickPreviewPanelEl) {
      closeQuickPreview();
      return;
    }

    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const openButton = target.closest<HTMLButtonElement>("[data-open-preview-path]");
    const path = openButton?.dataset.openPreviewPath;
    if (path) void openHistoryPath(path);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && selectedPreviewPath) {
      closeQuickPreview();
    }
  });
  historyListEl?.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement)) return;

    const reportPath = target.dataset.reportPath;
    if (reportPath) {
      void loadImportReport(reportPath);
      return;
    }

    const path = target.dataset.openPath;
    if (!path) return;
    void openHistoryPath(path);
  });
  fileListEl?.addEventListener("change", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (!target.classList.contains("file-select")) return;

    const path = target.dataset.path;
    if (!path) return;

    if (target.checked) {
      selectedPaths.add(path);
    } else {
      selectedPaths.delete(path);
    }

    updateSelectionSummary();
  });
  fileListEl?.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const previewButton = target.closest<HTMLButtonElement>("[data-preview-path]");
    const path = previewButton?.dataset.previewPath;
    if (path) openQuickPreview(path);
  });

  loadImportHistory();
});
