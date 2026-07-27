param(
  [string[]]$Roots,
  [int]$Limit = 10000
)

$ErrorActionPreference = "Stop"

$mediaExtensions = @(".mp4", ".mov", ".lrf", ".jpg", ".jpeg", ".dng", ".wav", ".srt")
$cameraDirNames = @("DCIM", "DJI", "PRIVATE", "MISC")

if (-not $Roots -or $Roots.Count -eq 0) {
  $Roots = Get-PSDrive -PSProvider FileSystem |
    Where-Object { Test-Path "$($_.Root)" } |
    ForEach-Object { $_.Root }
}

$results = New-Object System.Collections.Generic.List[object]

foreach ($root in $Roots) {
  foreach ($dirName in $cameraDirNames) {
    $candidate = Join-Path $root $dirName
    if (-not (Test-Path -LiteralPath $candidate -PathType Container)) {
      continue
    }

    Get-ChildItem -LiteralPath $candidate -Recurse -File -ErrorAction SilentlyContinue |
      Where-Object { $mediaExtensions -contains $_.Extension.ToLowerInvariant() } |
      ForEach-Object {
        if ($results.Count -ge $Limit) {
          return
        }

        $results.Add([pscustomobject]@{
          Name = $_.Name
          Extension = $_.Extension.TrimStart(".").ToLowerInvariant()
          SizeBytes = $_.Length
          Modified = $_.LastWriteTime
          Path = $_.FullName
          Drive = $root
        })
      }
  }
}

$results |
  Sort-Object Path |
  Format-Table Name, Extension, SizeBytes, Modified, Path -AutoSize
