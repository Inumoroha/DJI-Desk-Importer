use serde::{Deserialize, Serialize};
use std::{
    collections::{hash_map::DefaultHasher, HashSet},
    fs,
    hash::{Hash, Hasher},
    path::{Path, PathBuf},
    process::Command,
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, State};

#[cfg(windows)]
use std::os::windows::ffi::OsStrExt;
#[cfg(windows)]
use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;

const MEDIA_EXTENSIONS: &[&str] = &[
    "mp4", "mov", "lrf", "jpg", "jpeg", "dng", "wav", "srt",
];
const CAMERA_DIR_NAMES: &[&str] = &["DCIM", "DJI", "PRIVATE", "MISC"];
const MAX_FILES_PER_SCAN: usize = 10_000;
const MAX_THUMBNAILS_PER_REQUEST: usize = 120;

#[derive(Clone, Default)]
struct CancelRegistry {
    job_ids: Arc<Mutex<HashSet<String>>>,
}

#[derive(Serialize)]
struct MediaFile {
    name: String,
    extension: String,
    size_bytes: u64,
    modified_ms: Option<u128>,
    path: String,
    drive: String,
}

#[derive(Serialize)]
struct CandidateSource {
    drive: String,
    path: String,
    media_count: usize,
}

#[derive(Serialize)]
struct ScanResult {
    sources: Vec<CandidateSource>,
    files: Vec<MediaFile>,
    warnings: Vec<String>,
}

#[derive(Clone, Deserialize)]
struct ImportFileRequest {
    name: String,
    target_name: String,
    extension: String,
    size_bytes: u64,
    path: String,
    shoot_date: String,
    metadata: Option<MediaMetadata>,
}

#[derive(Clone, Deserialize)]
struct ImportRequest {
    destination_root: String,
    project_name: String,
    project_template: String,
    files: Vec<ImportFileRequest>,
}

#[derive(Deserialize)]
struct MetadataRequest {
    paths: Vec<String>,
}

#[derive(Clone, Serialize, Deserialize)]
struct MediaMetadata {
    path: String,
    duration_seconds: Option<f64>,
    width: Option<u32>,
    height: Option<u32>,
    fps: Option<f64>,
    codec: Option<String>,
    media_kind: String,
    error: Option<String>,
}

#[derive(Serialize)]
struct MetadataResult {
    items: Vec<MediaMetadata>,
    warnings: Vec<String>,
}

#[derive(Deserialize)]
struct ThumbnailFileRequest {
    path: String,
    extension: String,
    size_bytes: u64,
    modified_ms: Option<u128>,
}

#[derive(Deserialize)]
struct ThumbnailRequest {
    files: Vec<ThumbnailFileRequest>,
}

#[derive(Serialize)]
struct ThumbnailItem {
    source: String,
    thumbnail_path: Option<String>,
    cached: bool,
    error: Option<String>,
}

#[derive(Serialize)]
struct ThumbnailResult {
    items: Vec<ThumbnailItem>,
    warnings: Vec<String>,
}

#[derive(Serialize)]
struct ThumbnailCacheStatus {
    cache_dir: String,
    file_count: usize,
    total_bytes: u64,
}

enum ThumbnailError {
    FfmpegMissing,
    Message(String),
}

#[derive(Serialize)]
struct ImportPlanItem {
    source: String,
    destination: Option<String>,
    status: String,
    message: String,
}

#[derive(Serialize)]
struct ImportPlan {
    project_dir: String,
    items: Vec<ImportPlanItem>,
    ready_files: usize,
    duplicate_files: usize,
    conflict_files: usize,
    missing_files: usize,
}

#[derive(Serialize)]
struct ImportPreflight {
    plan: ImportPlan,
    selected_files: usize,
    selected_bytes: u64,
    bytes_to_copy: u64,
    available_bytes: Option<u64>,
    enough_space: bool,
    warnings: Vec<String>,
}

#[derive(Clone, Serialize)]
struct ImportProgress {
    job_id: String,
    total_files: usize,
    current_index: usize,
    current_file: Option<String>,
    copied_files: usize,
    skipped_files: usize,
    failed_files: usize,
    cancelled_files: usize,
    cancelled: bool,
    total_bytes: u64,
    completed_bytes: u64,
    message: String,
}

#[derive(Serialize, Deserialize)]
struct ImportOutcome {
    name: String,
    #[serde(default)]
    original_name: Option<String>,
    source: String,
    destination: Option<String>,
    status: String,
    message: String,
    metadata: Option<MediaMetadata>,
}

#[derive(Serialize, Deserialize)]
struct ImportSummary {
    job_id: String,
    started_ms: u128,
    finished_ms: u128,
    destination_root: String,
    project_dir: String,
    #[serde(default)]
    project_template: String,
    report_json_path: Option<String>,
    report_text_path: Option<String>,
    history_path: Option<String>,
    report_errors: Vec<String>,
    total_files: usize,
    copied_files: usize,
    skipped_files: usize,
    failed_files: usize,
    cancelled_files: usize,
    cancelled: bool,
    total_bytes: u64,
    completed_bytes: u64,
    outcomes: Vec<ImportOutcome>,
}

#[derive(Serialize, Deserialize)]
struct ImportHistoryEntry {
    job_id: String,
    started_ms: u128,
    finished_ms: u128,
    destination_root: String,
    project_dir: String,
    report_json_path: Option<String>,
    report_text_path: Option<String>,
    total_files: usize,
    copied_files: usize,
    skipped_files: usize,
    failed_files: usize,
    cancelled_files: usize,
    cancelled: bool,
    total_bytes: u64,
    completed_bytes: u64,
}

#[derive(Serialize)]
struct ImportHistoryResult {
    history_path: String,
    entries: Vec<ImportHistoryEntry>,
}

#[derive(Deserialize)]
struct ImportReportRequest {
    path: String,
}

#[tauri::command]
fn scan_media_drives() -> ScanResult {
    let mut files = Vec::new();
    let mut sources = Vec::new();
    let mut warnings = Vec::new();

    for drive in available_windows_drives() {
        for candidate_dir in candidate_camera_dirs(&drive) {
            let before_count = files.len();

            if let Err(error) = collect_media_files(&drive, &candidate_dir, &mut files) {
                warnings.push(format!(
                    "Could not scan {}: {}",
                    candidate_dir.display(),
                    error
                ));
            }

            let media_count = files.len().saturating_sub(before_count);
            if media_count > 0 {
                sources.push(CandidateSource {
                    drive: drive.display().to_string(),
                    path: candidate_dir.display().to_string(),
                    media_count,
                });
            }

            if files.len() >= MAX_FILES_PER_SCAN {
                warnings.push(format!(
                    "Stopped after {} files. Narrow the source folder for a full import scan.",
                    MAX_FILES_PER_SCAN
                ));
                return ScanResult {
                    sources,
                    files,
                    warnings,
                };
            }
        }
    }

    files.sort_by(|left, right| left.path.cmp(&right.path));

    ScanResult {
        sources,
        files,
        warnings,
    }
}

#[tauri::command]
fn load_import_history(app: AppHandle) -> Result<ImportHistoryResult, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate app data directory: {error}"))?;
    let history_path = app_data_dir.join("import-history.json");

    if !history_path.exists() {
        return Ok(ImportHistoryResult {
            history_path: history_path.display().to_string(),
            entries: Vec::new(),
        });
    }

    let history_json = fs::read_to_string(&history_path)
        .map_err(|error| format!("Could not read import history: {error}"))?;
    let entries = serde_json::from_str::<Vec<ImportHistoryEntry>>(&history_json)
        .map_err(|error| format!("Could not parse import history: {error}"))?;

    Ok(ImportHistoryResult {
        history_path: history_path.display().to_string(),
        entries,
    })
}

#[tauri::command]
fn load_import_report(request: ImportReportRequest) -> Result<ImportSummary, String> {
    let report_path = PathBuf::from(&request.path);
    if !report_path.is_file() {
        return Err(format!("Report file does not exist: {}", report_path.display()));
    }

    let report_json = fs::read_to_string(&report_path)
        .map_err(|error| format!("Could not read import report: {error}"))?;
    serde_json::from_str::<ImportSummary>(&report_json)
        .map_err(|error| format!("Could not parse import report: {error}"))
}

#[tauri::command]
fn analyze_media_metadata(request: MetadataRequest) -> Result<MetadataResult, String> {
    if request.paths.is_empty() {
        return Ok(MetadataResult {
            items: Vec::new(),
            warnings: Vec::new(),
        });
    }

    let mut items = Vec::with_capacity(request.paths.len().min(300));
    let mut warnings = Vec::new();

    for path in request.paths.iter().take(300) {
        match probe_one_media_file(path) {
            Ok(metadata) => items.push(metadata),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Err("ffprobe was not found. Install FFmpeg and make sure ffprobe is on PATH.".to_string());
            }
            Err(error) => {
                warnings.push(format!("Could not analyze {}: {}", path, error));
                items.push(MediaMetadata {
                    path: path.clone(),
                    duration_seconds: None,
                    width: None,
                    height: None,
                    fps: None,
                    codec: None,
                    media_kind: "unknown".to_string(),
                    error: Some(error.to_string()),
                });
            }
        }
    }

    if request.paths.len() > 300 {
        warnings.push("Only the first 300 visible files were analyzed.".to_string());
    }

    Ok(MetadataResult { items, warnings })
}

#[tauri::command]
fn generate_thumbnails(
    app: AppHandle,
    request: ThumbnailRequest,
) -> Result<ThumbnailResult, String> {
    if request.files.is_empty() {
        return Ok(ThumbnailResult {
            items: Vec::new(),
            warnings: Vec::new(),
        });
    }

    let thumbnail_dir = thumbnail_cache_dir(&app)?;
    fs::create_dir_all(&thumbnail_dir)
        .map_err(|error| format!("Could not create thumbnail cache: {error}"))?;

    let mut items = Vec::with_capacity(request.files.len().min(MAX_THUMBNAILS_PER_REQUEST));
    let mut warnings = Vec::new();

    for file in request.files.iter().take(MAX_THUMBNAILS_PER_REQUEST) {
        match generate_one_thumbnail(file, &thumbnail_dir) {
            Ok((thumbnail_path, cached)) => items.push(ThumbnailItem {
                source: file.path.clone(),
                thumbnail_path: Some(thumbnail_path.display().to_string()),
                cached,
                error: None,
            }),
            Err(ThumbnailError::FfmpegMissing) => {
                return Err(
                    "ffmpeg was not found. Install FFmpeg and make sure ffmpeg is on PATH."
                        .to_string(),
                );
            }
            Err(ThumbnailError::Message(error)) => items.push(ThumbnailItem {
                source: file.path.clone(),
                thumbnail_path: None,
                cached: false,
                error: Some(error),
            }),
        }
    }

    if request.files.len() > MAX_THUMBNAILS_PER_REQUEST {
        warnings.push(format!(
            "Only the first {} visible files were queued for thumbnails.",
            MAX_THUMBNAILS_PER_REQUEST
        ));
    }

    Ok(ThumbnailResult { items, warnings })
}

#[tauri::command]
fn thumbnail_cache_status(app: AppHandle) -> Result<ThumbnailCacheStatus, String> {
    let thumbnail_dir = thumbnail_cache_dir(&app)?;
    let (file_count, total_bytes) = thumbnail_cache_stats(&thumbnail_dir)?;

    Ok(ThumbnailCacheStatus {
        cache_dir: thumbnail_dir.display().to_string(),
        file_count,
        total_bytes,
    })
}

#[tauri::command]
fn clear_thumbnail_cache(app: AppHandle) -> Result<ThumbnailCacheStatus, String> {
    let thumbnail_dir = thumbnail_cache_dir(&app)?;

    if thumbnail_dir.exists() {
        for entry in fs::read_dir(&thumbnail_dir)
            .map_err(|error| format!("Could not read thumbnail cache: {error}"))?
        {
            let entry = entry.map_err(|error| format!("Could not inspect cache entry: {error}"))?;
            let path = entry.path();
            if path.is_file() {
                fs::remove_file(&path)
                    .map_err(|error| format!("Could not remove {}: {error}", path.display()))?;
            }
        }
    }

    thumbnail_cache_status(app)
}

#[tauri::command]
fn analyze_import_plan(request: ImportRequest) -> Result<ImportPlan, String> {
    build_import_plan(&request)
}

#[tauri::command]
fn preflight_import(request: ImportRequest) -> Result<ImportPreflight, String> {
    if request.files.is_empty() {
        return Err("Select at least one media file to import.".to_string());
    }

    let plan = build_import_plan(&request)?;
    let selected_files = request.files.len();
    let selected_bytes = request.files.iter().map(|file| file.size_bytes).sum();
    let bytes_to_copy = request
        .files
        .iter()
        .zip(plan.items.iter())
        .filter(|(_, item)| matches!(item.status.as_str(), "ready" | "conflict"))
        .map(|(file, _)| file.size_bytes)
        .sum();
    let available_bytes = free_space_for_path(Path::new(&request.destination_root))?;
    let enough_space = available_bytes
        .map(|available| available >= bytes_to_copy)
        .unwrap_or(true);
    let mut warnings = Vec::new();

    if plan.missing_files > 0 {
        warnings.push(format!(
            "{} selected source files could not be inspected.",
            plan.missing_files
        ));
    }

    if !enough_space {
        if let Some(available) = available_bytes {
            warnings.push(format!(
                "Not enough free space: {} bytes available, {} bytes required.",
                available, bytes_to_copy
            ));
        }
    }

    Ok(ImportPreflight {
        plan,
        selected_files,
        selected_bytes,
        bytes_to_copy,
        available_bytes,
        enough_space,
        warnings,
    })
}

fn build_import_plan(request: &ImportRequest) -> Result<ImportPlan, String> {
    if request.destination_root.trim().is_empty() {
        return Err("Enter a destination folder before checking duplicates.".to_string());
    }

    let destination_root = PathBuf::from(&request.destination_root);
    if !destination_root.is_dir() {
        return Err("Choose an existing destination folder.".to_string());
    }

    let project_dir_name = sanitized_project_dir(&request.project_name, "preview");
    let project_dir = destination_root.join(project_dir_name);
    let mut items = Vec::with_capacity(request.files.len());
    let mut ready_files = 0;
    let mut duplicate_files = 0;
    let mut conflict_files = 0;
    let mut missing_files = 0;

    for file in &request.files {
        let item = analyze_one_file(file, &project_dir, &request.project_template);

        match item.status.as_str() {
            "ready" => ready_files += 1,
            "duplicate" => duplicate_files += 1,
            "conflict" => conflict_files += 1,
            "missing" => missing_files += 1,
            _ => {}
        }

        items.push(item);
    }

    Ok(ImportPlan {
        project_dir: project_dir.display().to_string(),
        items,
        ready_files,
        duplicate_files,
        conflict_files,
        missing_files,
    })
}

#[tauri::command]
fn start_import_task(
    app: AppHandle,
    cancel_registry: State<CancelRegistry>,
    request: ImportRequest,
) -> Result<String, String> {
    if request.files.is_empty() {
        return Err("Select at least one media file to import.".to_string());
    }

    let destination_root = PathBuf::from(&request.destination_root);
    if !destination_root.is_dir() {
        return Err("Choose an existing destination folder.".to_string());
    }

    let job_id = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_millis()
        .to_string();
    let worker_job_id = job_id.clone();
    clear_import_cancelled(&cancel_registry, &job_id)?;
    let worker_cancel_registry = cancel_registry.inner().clone();

    tauri::async_runtime::spawn(async move {
        let _ = tauri::async_runtime::spawn_blocking(move || {
            run_import_job(app, worker_cancel_registry, worker_job_id, request);
        })
        .await;
    });

    Ok(job_id)
}

#[tauri::command]
fn cancel_import_task(
    cancel_registry: State<CancelRegistry>,
    job_id: String,
) -> Result<(), String> {
    let mut job_ids = cancel_registry
        .job_ids
        .lock()
        .map_err(|_| "Could not lock cancel registry.".to_string())?;
    job_ids.insert(job_id);
    Ok(())
}

fn analyze_one_file(
    file: &ImportFileRequest,
    project_dir: &Path,
    project_template: &str,
) -> ImportPlanItem {
    let source_path = PathBuf::from(&file.path);
    let source_metadata = match fs::metadata(&source_path) {
        Ok(metadata) => metadata,
        Err(error) => {
            return ImportPlanItem {
                source: file.path.clone(),
                destination: None,
                status: "missing".to_string(),
                message: format!("Source is unavailable: {error}"),
            }
        }
    };

    let destination_dir = destination_dir_for_file(file, project_dir, project_template);
    let target_name = target_file_name(file);
    let duplicate_path = destination_dir.join(&target_name);

    if !duplicate_path.exists() {
        return ImportPlanItem {
            source: file.path.clone(),
            destination: Some(duplicate_path.display().to_string()),
            status: "ready".to_string(),
            message: "Ready to copy".to_string(),
        };
    }

    match fs::metadata(&duplicate_path) {
        Ok(metadata) if metadata.len() == source_metadata.len() => ImportPlanItem {
            source: file.path.clone(),
            destination: Some(duplicate_path.display().to_string()),
            status: "duplicate".to_string(),
            message: "Same file name and size already exists; import will skip it.".to_string(),
        },
        Ok(metadata) => {
            let renamed_path = unique_destination_path(&destination_dir, &target_name);
            ImportPlanItem {
                source: file.path.clone(),
                destination: Some(renamed_path.display().to_string()),
                status: "conflict".to_string(),
                message: format!(
                    "Same file name exists with different size (existing {}, source {} bytes); import will copy with a new name.",
                    metadata.len(),
                    source_metadata.len()
                ),
            }
        }
        Err(error) => ImportPlanItem {
            source: file.path.clone(),
            destination: None,
            status: "missing".to_string(),
            message: format!("Could not inspect destination: {error}"),
        },
    }
}

fn probe_one_media_file(path: &str) -> Result<MediaMetadata, std::io::Error> {
    let output = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            path,
        ])
        .output()?;

    if !output.status.success() {
        return Ok(MediaMetadata {
            path: path.to_string(),
            duration_seconds: None,
            width: None,
            height: None,
            fps: None,
            codec: None,
            media_kind: "unknown".to_string(),
            error: Some(String::from_utf8_lossy(&output.stderr).trim().to_string()),
        });
    }

    let parsed: serde_json::Value = match serde_json::from_slice(&output.stdout) {
        Ok(value) => value,
        Err(error) => {
            return Ok(MediaMetadata {
                path: path.to_string(),
                duration_seconds: None,
                width: None,
                height: None,
                fps: None,
                codec: None,
                media_kind: "unknown".to_string(),
                error: Some(format!("Could not parse ffprobe output: {error}")),
            })
        }
    };

    let streams = parsed
        .get("streams")
        .and_then(|streams| streams.as_array())
        .cloned()
        .unwrap_or_default();
    let preferred_stream = streams
        .iter()
        .find(|stream| stream.get("codec_type").and_then(|value| value.as_str()) == Some("video"))
        .or_else(|| streams.first());

    let format_duration = parsed
        .get("format")
        .and_then(|format| format.get("duration"))
        .and_then(json_string_as_f64);
    let stream_duration = preferred_stream
        .and_then(|stream| stream.get("duration"))
        .and_then(json_string_as_f64);
    let codec = preferred_stream
        .and_then(|stream| stream.get("codec_name"))
        .and_then(|value| value.as_str())
        .map(ToString::to_string);
    let width = preferred_stream
        .and_then(|stream| stream.get("width"))
        .and_then(|value| value.as_u64())
        .map(|value| value as u32);
    let height = preferred_stream
        .and_then(|stream| stream.get("height"))
        .and_then(|value| value.as_u64())
        .map(|value| value as u32);
    let fps = preferred_stream
        .and_then(|stream| stream.get("avg_frame_rate").or_else(|| stream.get("r_frame_rate")))
        .and_then(|value| value.as_str())
        .and_then(parse_frame_rate);
    let media_kind = preferred_stream
        .and_then(|stream| stream.get("codec_type"))
        .and_then(|value| value.as_str())
        .unwrap_or("unknown")
        .to_string();

    Ok(MediaMetadata {
        path: path.to_string(),
        duration_seconds: format_duration.or(stream_duration),
        width,
        height,
        fps,
        codec,
        media_kind,
        error: None,
    })
}

fn json_string_as_f64(value: &serde_json::Value) -> Option<f64> {
    value
        .as_str()
        .and_then(|value| value.parse::<f64>().ok())
        .or_else(|| value.as_f64())
}

fn parse_frame_rate(value: &str) -> Option<f64> {
    if value == "0/0" {
        return None;
    }

    if let Some((numerator, denominator)) = value.split_once('/') {
        let numerator = numerator.parse::<f64>().ok()?;
        let denominator = denominator.parse::<f64>().ok()?;
        if denominator == 0.0 {
            return None;
        }
        return Some(numerator / denominator);
    }

    value.parse::<f64>().ok()
}

fn generate_one_thumbnail(
    file: &ThumbnailFileRequest,
    thumbnail_dir: &Path,
) -> Result<(PathBuf, bool), ThumbnailError> {
    let source_path = PathBuf::from(&file.path);
    if !source_path.is_file() {
        return Err(ThumbnailError::Message(format!(
            "Source is unavailable: {}",
            source_path.display()
        )));
    }

    let thumbnail_path = thumbnail_cache_path(thumbnail_dir, file);
    if thumbnail_path
        .metadata()
        .map(|metadata| metadata.len() > 0)
        .unwrap_or(false)
    {
        return Ok((thumbnail_path, true));
    }

    let partial_path = thumbnail_path.with_extension("jpg.partial");
    if partial_path.exists() {
        let _ = fs::remove_file(&partial_path);
    }

    let output = Command::new("ffmpeg")
        .args([
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            &file.path,
            "-vf",
            "thumbnail,scale='min(240,iw)':-2",
            "-frames:v",
            "1",
        ])
        .arg(&partial_path)
        .output()
        .map_err(|error| {
            if error.kind() == std::io::ErrorKind::NotFound {
                ThumbnailError::FfmpegMissing
            } else {
                ThumbnailError::Message(error.to_string())
            }
        })?;

    if !output.status.success() {
        let message = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let _ = fs::remove_file(&partial_path);
        return Err(ThumbnailError::Message(if message.is_empty() {
            "ffmpeg could not generate a thumbnail.".to_string()
        } else {
            message
        }));
    }

    if !partial_path
        .metadata()
        .map(|metadata| metadata.len() > 0)
        .unwrap_or(false)
    {
        let _ = fs::remove_file(&partial_path);
        return Err(ThumbnailError::Message(
            "ffmpeg produced an empty thumbnail.".to_string(),
        ));
    }

    fs::rename(&partial_path, &thumbnail_path)
        .map_err(|error| ThumbnailError::Message(error.to_string()))?;

    Ok((thumbnail_path, false))
}

fn thumbnail_cache_path(thumbnail_dir: &Path, file: &ThumbnailFileRequest) -> PathBuf {
    let mut hasher = DefaultHasher::new();
    file.path.hash(&mut hasher);
    file.extension.hash(&mut hasher);
    file.size_bytes.hash(&mut hasher);
    file.modified_ms.hash(&mut hasher);
    thumbnail_dir.join(format!("{:016x}.jpg", hasher.finish()))
}

fn thumbnail_cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate app data directory: {error}"))?;
    Ok(app_data_dir.join("thumbnails"))
}

fn thumbnail_cache_stats(thumbnail_dir: &Path) -> Result<(usize, u64), String> {
    if !thumbnail_dir.exists() {
        return Ok((0, 0));
    }

    let mut file_count = 0usize;
    let mut total_bytes = 0u64;

    for entry in fs::read_dir(thumbnail_dir)
        .map_err(|error| format!("Could not read thumbnail cache: {error}"))?
    {
        let entry = entry.map_err(|error| format!("Could not inspect cache entry: {error}"))?;
        let metadata = entry
            .metadata()
            .map_err(|error| format!("Could not inspect cache metadata: {error}"))?;
        if metadata.is_file() {
            file_count += 1;
            total_bytes += metadata.len();
        }
    }

    Ok((file_count, total_bytes))
}

#[cfg(windows)]
fn free_space_for_path(path: &Path) -> Result<Option<u64>, String> {
    let wide_path: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut available_bytes = 0u64;
    let ok = unsafe {
        GetDiskFreeSpaceExW(
            wide_path.as_ptr(),
            &mut available_bytes,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    };

    if ok == 0 {
        return Err(format!(
            "Could not check free space for {}.",
            path.display()
        ));
    }

    Ok(Some(available_bytes))
}

#[cfg(not(windows))]
fn free_space_for_path(_path: &Path) -> Result<Option<u64>, String> {
    Ok(None)
}

fn run_import_job(
    app: AppHandle,
    cancel_registry: CancelRegistry,
    job_id: String,
    request: ImportRequest,
) {
    let started_ms = unix_time_ms();
    let destination_root = PathBuf::from(&request.destination_root);
    let project_dir_name = sanitized_project_dir(&request.project_name, &job_id);
    let project_dir = destination_root.join(project_dir_name);
    let project_template = normalized_project_template(&request.project_template);
    let total_files = request.files.len();
    let total_bytes = request.files.iter().map(|file| file.size_bytes).sum();
    let mut setup_errors = Vec::new();

    if let Err(error) = create_project_template_dirs(&project_dir, &project_template) {
        setup_errors.push(error);
    }

    let mut progress = ImportProgress {
        job_id: job_id.clone(),
        total_files,
        current_index: 0,
        current_file: None,
        copied_files: 0,
        skipped_files: 0,
        failed_files: 0,
        cancelled_files: 0,
        cancelled: false,
        total_bytes,
        completed_bytes: 0,
        message: "Import queued".to_string(),
    };
    let mut outcomes = Vec::with_capacity(total_files);

    emit_import_progress(&app, &progress);

    let mut processed_files = 0usize;

    for (index, file) in request.files.iter().enumerate() {
        if is_import_cancelled(&cancel_registry, &job_id) {
            progress.cancelled = true;
            progress.cancelled_files = total_files.saturating_sub(processed_files);
            progress.message = "Import cancelled".to_string();
            emit_import_progress(&app, &progress);

            for cancelled_file in request.files.iter().skip(index) {
                outcomes.push(cancelled_outcome(cancelled_file));
            }

            break;
        }

        progress.current_index = index + 1;
        progress.current_file = Some(file.name.clone());
        progress.message = format!("Importing {}", file.name);
        emit_import_progress(&app, &progress);

        let outcome = import_one_file(file, &project_dir, &project_template);

        match outcome.status.as_str() {
            "copied" => {
                progress.copied_files += 1;
                progress.completed_bytes += file.size_bytes;
            }
            "skipped" => {
                progress.skipped_files += 1;
                progress.completed_bytes += file.size_bytes;
            }
            _ => {
                progress.failed_files += 1;
            }
        }

        progress.message = outcome.message.clone();
        emit_import_progress(&app, &progress);
        outcomes.push(outcome);
        processed_files += 1;
    }

    progress.cancelled = progress.cancelled || is_import_cancelled(&cancel_registry, &job_id);
    progress.cancelled_files = outcomes
        .iter()
        .filter(|outcome| outcome.status == "cancelled")
        .count();

    let mut summary = ImportSummary {
        job_id: job_id.clone(),
        started_ms,
        finished_ms: unix_time_ms(),
        destination_root: destination_root.display().to_string(),
        project_dir: project_dir.display().to_string(),
        project_template,
        report_json_path: Some(project_dir.join("import-report.json").display().to_string()),
        report_text_path: Some(project_dir.join("import-report.txt").display().to_string()),
        history_path: None,
        report_errors: setup_errors,
        total_files,
        copied_files: progress.copied_files,
        skipped_files: progress.skipped_files,
        failed_files: progress.failed_files,
        cancelled_files: progress.cancelled_files,
        cancelled: progress.cancelled,
        total_bytes,
        completed_bytes: progress.completed_bytes,
        outcomes,
    };

    if let Err(error) = write_import_reports(&summary, &project_dir) {
        summary.report_errors.push(error);
    }

    match append_import_history(&app, &summary) {
        Ok(history_path) => summary.history_path = Some(history_path),
        Err(error) => summary.report_errors.push(error),
    }

    let _ = app.emit("import-complete", &summary);
    let _ = clear_import_cancelled(&cancel_registry, &job_id);
}

fn write_import_reports(summary: &ImportSummary, project_dir: &Path) -> Result<(), String> {
    fs::create_dir_all(project_dir)
        .map_err(|error| format!("Could not create report folder: {error}"))?;

    let json = serde_json::to_string_pretty(summary)
        .map_err(|error| format!("Could not serialize JSON report: {error}"))?;
    fs::write(project_dir.join("import-report.json"), json)
        .map_err(|error| format!("Could not write JSON report: {error}"))?;

    fs::write(project_dir.join("import-report.txt"), text_report(summary))
        .map_err(|error| format!("Could not write text report: {error}"))?;

    Ok(())
}

fn text_report(summary: &ImportSummary) -> String {
    let mut report = String::new();

    report.push_str("DJI Desk Importer Report\n");
    report.push_str("========================\n\n");
    report.push_str(&format!("Job ID: {}\n", summary.job_id));
    report.push_str(&format!("Started: {}\n", summary.started_ms));
    report.push_str(&format!("Finished: {}\n", summary.finished_ms));
    report.push_str(&format!("Destination root: {}\n", summary.destination_root));
    report.push_str(&format!("Project template: {}\n", summary.project_template));
    report.push_str(&format!("Project dir: {}\n\n", summary.project_dir));
    report.push_str(&format!("Total files: {}\n", summary.total_files));
    report.push_str(&format!("Copied: {}\n", summary.copied_files));
    report.push_str(&format!("Skipped: {}\n", summary.skipped_files));
    report.push_str(&format!("Failed: {}\n", summary.failed_files));
    report.push_str(&format!("Cancelled: {}\n", summary.cancelled));
    report.push_str(&format!("Cancelled files: {}\n", summary.cancelled_files));
    report.push_str(&format!("Total bytes: {}\n", summary.total_bytes));
    report.push_str(&format!("Verified bytes: {}\n\n", summary.completed_bytes));
    report.push_str("Files\n");
    report.push_str("-----\n");

    for outcome in &summary.outcomes {
        report.push_str(&format!(
            "[{}] {}\n  Source: {}\n",
            outcome.status.to_uppercase(),
            outcome.name,
            outcome.source
        ));

        if let Some(original_name) = &outcome.original_name {
            if original_name != &outcome.name {
                report.push_str(&format!("  Original name: {original_name}\n"));
                report.push_str(&format!("  Imported name: {}\n", outcome.name));
            }
        }

        if let Some(destination) = &outcome.destination {
            report.push_str(&format!("  Destination: {destination}\n"));
        }

        if let Some(metadata) = &outcome.metadata {
            report.push_str(&format!(
                "  Metadata: duration={:?}, resolution={}x{}, fps={:?}, codec={:?}\n",
                metadata.duration_seconds,
                metadata.width.unwrap_or_default(),
                metadata.height.unwrap_or_default(),
                metadata.fps,
                metadata.codec
            ));
        }

        report.push_str(&format!("  Message: {}\n\n", outcome.message));
    }

    report
}

fn append_import_history(app: &AppHandle, summary: &ImportSummary) -> Result<String, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate app data directory: {error}"))?;
    fs::create_dir_all(&app_data_dir)
        .map_err(|error| format!("Could not create app data directory: {error}"))?;

    let history_path = app_data_dir.join("import-history.json");
    let mut history = if history_path.exists() {
        let history_json = fs::read_to_string(&history_path)
            .map_err(|error| format!("Could not read import history: {error}"))?;
        serde_json::from_str::<Vec<ImportHistoryEntry>>(&history_json).unwrap_or_default()
    } else {
        Vec::new()
    };

    history.push(ImportHistoryEntry {
        job_id: summary.job_id.clone(),
        started_ms: summary.started_ms,
        finished_ms: summary.finished_ms,
        destination_root: summary.destination_root.clone(),
        project_dir: summary.project_dir.clone(),
        report_json_path: summary.report_json_path.clone(),
        report_text_path: summary.report_text_path.clone(),
        total_files: summary.total_files,
        copied_files: summary.copied_files,
        skipped_files: summary.skipped_files,
        failed_files: summary.failed_files,
        cancelled_files: summary.cancelled_files,
        cancelled: summary.cancelled,
        total_bytes: summary.total_bytes,
        completed_bytes: summary.completed_bytes,
    });

    let history_json = serde_json::to_string_pretty(&history)
        .map_err(|error| format!("Could not serialize import history: {error}"))?;
    fs::write(&history_path, history_json)
        .map_err(|error| format!("Could not write import history: {error}"))?;

    Ok(history_path.display().to_string())
}

fn import_one_file(
    file: &ImportFileRequest,
    project_dir: &Path,
    project_template: &str,
) -> ImportOutcome {
    let source_path = PathBuf::from(&file.path);
    let destination_dir = destination_dir_for_file(file, project_dir, project_template);

    if let Err(error) = fs::create_dir_all(&destination_dir) {
        return failed_outcome(file, format!("Could not create destination folder: {error}"));
    }

    let source_metadata = match fs::metadata(&source_path) {
        Ok(metadata) => metadata,
        Err(error) => return failed_outcome(file, format!("Could not read source file: {error}")),
    };
    let source_size = source_metadata.len();
    let target_name = target_file_name(file);
    let destination_path = unique_destination_path(&destination_dir, &target_name);

    if destination_path.exists() {
        return failed_outcome(file, "Destination collision was not resolved.".to_string());
    }

    let duplicate_path = destination_dir.join(&target_name);
    if duplicate_path.exists() {
        if let Ok(metadata) = fs::metadata(&duplicate_path) {
            if metadata.len() == source_size {
                return ImportOutcome {
                    name: target_name.clone(),
                    original_name: Some(file.name.clone()),
                    source: file.path.clone(),
                    destination: Some(duplicate_path.display().to_string()),
                    status: "skipped".to_string(),
                    message: format!("Skipped existing {target_name}"),
                    metadata: file.metadata.clone(),
                };
            }
        }
    }

    let partial_path = partial_destination_path(&destination_path);
    if partial_path.exists() {
        let _ = fs::remove_file(&partial_path);
    }

    if let Err(error) = fs::copy(&source_path, &partial_path) {
        let _ = fs::remove_file(&partial_path);
        return failed_outcome(file, format!("Copy failed: {error}"));
    }

    match fs::metadata(&partial_path) {
        Ok(metadata) if metadata.len() == source_size => {}
        Ok(metadata) => {
            let _ = fs::remove_file(&partial_path);
            return failed_outcome(
                file,
                format!(
                    "Size check failed: source {} bytes, copied {} bytes",
                    source_size,
                    metadata.len()
                ),
            );
        }
        Err(error) => {
            let _ = fs::remove_file(&partial_path);
            return failed_outcome(file, format!("Could not verify copy: {error}"));
        }
    }

    if let Err(error) = fs::rename(&partial_path, &destination_path) {
        let _ = fs::remove_file(&partial_path);
        return failed_outcome(file, format!("Could not finalize copy: {error}"));
    }

    ImportOutcome {
        name: target_name.clone(),
        original_name: Some(file.name.clone()),
        source: file.path.clone(),
        destination: Some(destination_path.display().to_string()),
        status: "copied".to_string(),
        message: format!("Copied {target_name}"),
        metadata: file.metadata.clone(),
    }
}

fn emit_import_progress(app: &AppHandle, progress: &ImportProgress) {
    let _ = app.emit("import-progress", progress);
}

fn failed_outcome(file: &ImportFileRequest, message: String) -> ImportOutcome {
    ImportOutcome {
        name: target_file_name(file),
        original_name: Some(file.name.clone()),
        source: file.path.clone(),
        destination: None,
        status: "failed".to_string(),
        message,
        metadata: file.metadata.clone(),
    }
}

fn cancelled_outcome(file: &ImportFileRequest) -> ImportOutcome {
    ImportOutcome {
        name: target_file_name(file),
        original_name: Some(file.name.clone()),
        source: file.path.clone(),
        destination: None,
        status: "cancelled".to_string(),
        message: "Import was cancelled before this file was copied.".to_string(),
        metadata: file.metadata.clone(),
    }
}

fn is_import_cancelled(cancel_registry: &CancelRegistry, job_id: &str) -> bool {
    cancel_registry
        .job_ids
        .lock()
        .map(|job_ids| job_ids.contains(job_id))
        .unwrap_or(false)
}

fn clear_import_cancelled(
    cancel_registry: &CancelRegistry,
    job_id: &str,
) -> Result<(), String> {
    let mut job_ids = cancel_registry
        .job_ids
        .lock()
        .map_err(|_| "Could not lock cancel registry.".to_string())?;
    job_ids.remove(job_id);
    Ok(())
}

fn unix_time_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or_default()
}

fn sanitized_project_dir(project_name: &str, _job_id: &str) -> String {
    let sanitized = sanitize_path_segment(project_name);
    if sanitized.is_empty() {
        "DJI_Import".to_string()
    } else {
        sanitized
    }
}

fn sanitize_path_segment(segment: &str) -> String {
    segment
        .chars()
        .map(|character| match character {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            character if character.is_control() => '_',
            character => character,
        })
        .collect::<String>()
        .trim()
        .trim_matches('.')
        .to_string()
}

fn category_from_extension(extension: &str) -> &'static str {
    match extension.to_ascii_lowercase().as_str() {
        "mp4" | "mov" => "Video",
        "jpg" | "jpeg" | "dng" => "Photo",
        _ => "Sidecar",
    }
}

fn destination_dir_for_file(
    file: &ImportFileRequest,
    project_dir: &Path,
    project_template: &str,
) -> PathBuf {
    let category = category_from_extension(&file.extension);
    let shoot_date = sanitize_path_segment(&file.shoot_date);
    media_root_for_template(project_dir, project_template)
        .join(shoot_date)
        .join(category)
}

fn media_root_for_template(project_dir: &Path, project_template: &str) -> PathBuf {
    if normalized_project_template(project_template) == "standard" {
        project_dir.to_path_buf()
    } else {
        project_dir.join("Footage")
    }
}

fn normalized_project_template(project_template: &str) -> String {
    match project_template {
        "vlog" | "ride" | "review" | "timelapse" => project_template.to_string(),
        _ => "standard".to_string(),
    }
}

fn project_template_dirs(project_template: &str) -> Vec<&'static str> {
    match normalized_project_template(project_template).as_str() {
        "vlog" => vec!["Footage", "Proxy", "Audio", "Music", "Graphics", "Exports", "Project Files"],
        "ride" => vec!["Footage", "Proxy", "GPS", "Audio", "Exports", "Project Files"],
        "review" => vec!["Footage", "Proxy", "Product Shots", "Voiceover", "Exports", "Project Files"],
        "timelapse" => vec!["Footage", "Stills", "Sequences", "Proxy", "Exports", "Project Files"],
        _ => Vec::new(),
    }
}

fn create_project_template_dirs(project_dir: &Path, project_template: &str) -> Result<(), String> {
    fs::create_dir_all(project_dir)
        .map_err(|error| format!("Could not create project folder: {error}"))?;

    for dir in project_template_dirs(project_template) {
        fs::create_dir_all(project_dir.join(dir))
            .map_err(|error| format!("Could not create template folder {dir}: {error}"))?;
    }

    Ok(())
}

fn target_file_name(file: &ImportFileRequest) -> String {
    let sanitized = sanitize_path_segment(&file.target_name);
    if sanitized.is_empty() {
        sanitize_path_segment(&file.name)
    } else {
        sanitized
    }
}

fn unique_destination_path(destination_dir: &Path, file_name: &str) -> PathBuf {
    let candidate = destination_dir.join(file_name);
    if !candidate.exists() {
        return candidate;
    }

    let source_name = Path::new(file_name);
    let stem = source_name
        .file_stem()
        .map(|stem| stem.to_string_lossy().to_string())
        .unwrap_or_else(|| "media".to_string());
    let extension = source_name
        .extension()
        .map(|extension| extension.to_string_lossy().to_string());

    for index in 2..10_000 {
        let next_name = match &extension {
            Some(extension) => format!("{stem}_{index}.{extension}"),
            None => format!("{stem}_{index}"),
        };
        let next_candidate = destination_dir.join(next_name);
        if !next_candidate.exists() {
            return next_candidate;
        }
    }

    destination_dir.join(format!("{stem}_copy"))
}

fn partial_destination_path(destination_path: &Path) -> PathBuf {
    let file_name = destination_path
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| "copy".to_string());

    destination_path.with_file_name(format!("{file_name}.partial"))
}

fn available_windows_drives() -> Vec<PathBuf> {
    ('A'..='Z')
        .filter_map(|letter| {
            let root = PathBuf::from(format!("{letter}:\\"));
            root.exists().then_some(root)
        })
        .collect()
}

fn candidate_camera_dirs(drive: &Path) -> Vec<PathBuf> {
    CAMERA_DIR_NAMES
        .iter()
        .map(|dir_name| drive.join(dir_name))
        .filter(|path| path.is_dir())
        .collect()
}

fn collect_media_files(
    drive: &Path,
    root: &Path,
    files: &mut Vec<MediaFile>,
) -> Result<(), std::io::Error> {
    let mut pending_dirs = vec![root.to_path_buf()];

    while let Some(dir) = pending_dirs.pop() {
        for entry in fs::read_dir(&dir)? {
            let entry = entry?;
            let path = entry.path();
            let file_type = entry.file_type()?;

            if file_type.is_dir() {
                pending_dirs.push(path);
                continue;
            }

            if !file_type.is_file() || !is_media_file(&path) {
                continue;
            }

            let metadata = entry.metadata()?;
            let modified_ms = metadata
                .modified()
                .ok()
                .and_then(|modified| modified.duration_since(UNIX_EPOCH).ok())
                .map(|duration| duration.as_millis());

            files.push(MediaFile {
                name: entry.file_name().to_string_lossy().to_string(),
                extension: path
                    .extension()
                    .map(|extension| extension.to_string_lossy().to_ascii_lowercase())
                    .unwrap_or_default(),
                size_bytes: metadata.len(),
                modified_ms,
                path: path.display().to_string(),
                drive: drive.display().to_string(),
            });

            if files.len() >= MAX_FILES_PER_SCAN {
                return Ok(());
            }
        }
    }

    Ok(())
}

fn is_media_file(path: &Path) -> bool {
    path.extension()
        .map(|extension| extension.to_string_lossy().to_ascii_lowercase())
        .is_some_and(|extension| MEDIA_EXTENSIONS.contains(&extension.as_str()))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(CancelRegistry::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            scan_media_drives,
            load_import_history,
            load_import_report,
            analyze_media_metadata,
            generate_thumbnails,
            thumbnail_cache_status,
            clear_thumbnail_cache,
            analyze_import_plan,
            preflight_import,
            cancel_import_task,
            start_import_task
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
