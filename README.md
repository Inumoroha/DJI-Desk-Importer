# DJI Desk Importer

DJI Desk Importer is a desktop media intake prototype for DJI Action camera workflows.

The current skeleton includes:

- `docs/ROADMAP.md`: product roadmap and staged delivery plan.
- `app/`: Tauri 2 + Vite + TypeScript desktop app.
- `scripts/scan-dji-media.ps1`: standalone Windows drive scanner prototype.
- Async import task support with file-level progress events and size verification.

## Start The App

Use `npm.cmd` on this machine because PowerShell script execution blocks `npm.ps1`.

```powershell
cd app
npm.cmd install
npm.cmd run tauri dev
```

The Tauri desktop app is required for the drive scanning command. The Vite-only web preview can show the UI, but it cannot call the Rust filesystem scanner.

## Language

Use the language selector in the top bar to switch between English and Chinese. The selection is saved locally in the browser storage used by the Tauri webview.

## Import Flow

1. Scan drives.
2. Review the detected files. Scanned files are selected by default.
3. Filter by type or date if needed, then use `Select visible` or `Clear visible` for batch selection.
4. Optionally click `Analyze Metadata` to read duration, resolution, FPS, and codec for the current visible files.
5. Choose a destination folder with `Browse...`, or enter a path such as `D:\Footage`.
6. Enter an optional project name such as `2026-07-05_Ride`.
7. Choose a project template such as Standard, Vlog, Ride, Review, or Timelapse.
8. Choose a naming rule: keep original names, date + sequence + original name, or project + date + sequence.
9. Review the `Import as` column to see the target file name before copying.
10. Start import.
11. Review the preflight confirmation, including selected size, bytes to copy, available target space, duplicates, renamed files, and missing files.

When a destination folder is entered, the app checks the planned import target before copying:

- `Ready`: no matching target file exists.
- `Duplicate`: the same file name and size already exists; import will skip it.
- `Rename`: the same file name exists with a different size; import will copy with a new numbered name.
- `Missing`: the source file cannot be inspected.

If the target drive does not have enough free space for files that need copying, the app blocks the import before it starts.

The app copies files in a background task, writes each file through a `.partial` temporary file, verifies the copied file size, then finalizes it. Files are organized as:

```text
Destination\
  ProjectName\
    YYYY-MM-DD\
      Video\
      Photo\
      Sidecar\
```

The `Standard` template keeps this direct date/type layout. Other templates import media under `Footage\YYYY-MM-DD\...` and create editing-friendly project folders such as `Proxy`, `Audio`, `Exports`, `Project Files`, and template-specific folders like `GPS`, `Voiceover`, or `Sequences`.

During an active import, `Cancel Import` requests a clean stop. The current file is allowed to finish, the remaining queue is marked as cancelled, completed files are kept, and the import report records cancelled files.

`Analyze Metadata` uses `ffprobe` from FFmpeg when available on `PATH`. Metadata analysis is manual so scanning remains fast, analyzes up to the first 300 currently visible files, and any analyzed metadata is included in the import reports.

`Generate Thumbnails` uses `ffmpeg` from FFmpeg when available on `PATH`. It creates cached JPG previews for the first 120 currently visible video/photo files, then shows them in the media table so scanning stays quick. Click a thumbnail or file name to open an in-app quick preview with playable MP4/MOV video, larger image previews, file details, paths, and any analyzed metadata.

After scanning or changing filters, the app automatically queues cached thumbnail generation for the first 48 currently visible files in small background batches. `Generate Thumbnails` remains available to fill in the rest of the current view.

Thumbnail previews are cached under the app data folder in `thumbnails`. The media toolbar shows the current cache size and file count, and `Clear Cache` removes cached thumbnails without touching imported media.

If the webview cannot load an image or play a video, the preview panel shows a diagnostic hint and keeps the `Open File` fallback available. DJI HEVC/H.265 files may require a system codec or an external player.

Each completed import writes:

```text
ProjectName\
  import-report.json
  import-report.txt
```

The app also appends a lightweight local history file:

```text
%APPDATA%\com.djidesk.importer\import-history.json
```

The app sidebar includes an import history panel. It reads this local history file, shows recent import summaries, opens project folders or text reports with the system default app, and can expand a JSON report inside the app to review file-level outcomes, failure reasons, source/destination paths, and captured metadata.

## Web Preview

```powershell
cd app
npm.cmd run dev
```

Then open:

```text
http://127.0.0.1:1420
```

## Standalone Scanner

Scan all Windows filesystem drives:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\scan-dji-media.ps1
```

Scan a specific root:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\scan-dji-media.ps1 -Roots "E:\"
```

The prototype looks for camera-style folders such as `DCIM`, `DJI`, `PRIVATE`, and `MISC`, then lists common media sidecar types such as `MP4`, `MOV`, `LRF`, `JPG`, `DNG`, `WAV`, and `SRT`.

