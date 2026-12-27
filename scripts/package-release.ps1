$ErrorActionPreference = 'Stop'
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if (-not (Test-Path -LiteralPath (Join-Path $projectRoot 'dist/index.html'))) {
  throw 'Run npm run build before packaging.'
}
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$releaseDirectory = Join-Path $projectRoot 'releases'
[IO.Directory]::CreateDirectory($releaseDirectory) | Out-Null
$archivePath = Join-Path $releaseDirectory ('Krikbuzz-Live-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.zip')
$fileNames = @('README.md', 'architecture.md', 'package.json', 'package-lock.json',
  'index.html', 'vite.config.js', 'playwright.config.js', 'Dockerfile', '.dockerignore', '.gitignore',
  '.env.example', 'render.yaml', 'Start-Krikbuzz.cmd')
$files = @($fileNames | ForEach-Object { Get-Item -LiteralPath (Join-Path $projectRoot $_) -Force })
foreach ($folder in @('server', 'client', 'public', 'scripts', 'tests', 'dist', '.github')) {
  $files += Get-ChildItem -LiteralPath (Join-Path $projectRoot $folder) -Recurse -File -Force
}
$archive = [IO.Compression.ZipFile]::Open($archivePath, [IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($file in $files) {
    if (($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Symlinks are not permitted in release inputs.' }
    $entry = $file.FullName.Substring($projectRoot.Length + 1).Replace('\', '/')
    if ($file.Name -ne '.env.example' -and ($file.Name -like '.env*' -or $file.Extension -in @('.sqlite', '.db', '.log', '.pem', '.key'))) {
      throw "Private runtime file found in release inputs: $entry"
    }
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, 'Krikbuzz-Live/' + $entry,
      [IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
} finally { $archive.Dispose() }
Write-Output "Release archive: $archivePath"
Write-Output 'Includes source, production build, tests and documentation. Excludes .env, accounts, databases, backups, dependencies, test reports and local working notes.'
