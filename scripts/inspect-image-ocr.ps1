param(
  [Parameter(Mandatory = $true)][string]$Path,
  [string]$Contains = ''
)

$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSEdition -ne 'Desktop') { throw 'Use Windows PowerShell 5.1 for this local Windows OCR reader.' }
if ($Contains.Length -gt 240) { throw 'Keep the text query within 240 characters.' }
$file = Get-Item -LiteralPath $Path
if ($file.PSIsContainer -or $file.Length -lt 30 -or $file.Length -gt 1000000) { throw 'Choose a PNG or JPEG file up to 1 MB.' }
$bytes = [IO.File]::ReadAllBytes($file.FullName)
$png = [BitConverter]::ToString($bytes, 0, 8) -eq '89-50-4E-47-0D-0A-1A-0A'
$jpeg = [BitConverter]::ToString($bytes, 0, 3) -eq 'FF-D8-FF'
if (!$png -and !$jpeg) { throw 'The file header is not PNG or JPEG.' }

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType=WindowsRuntime]
$bridge = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Length -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
if (!$bridge) { throw 'Windows OCR is unavailable.' }

function Read-Operation($Operation, [type]$Type) {
  $task = $bridge.MakeGenericMethod($Type).Invoke($null, @($Operation))
  if (!$task.Wait(6000)) { throw 'Local OCR exceeded the operation timeout.' }
  $task.Result
}

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (!$engine) { throw 'Install a supported Windows OCR language pack for this account.' }
$storageFile = Read-Operation ([Windows.Storage.StorageFile]::GetFileFromPathAsync($file.FullName)) ([Windows.Storage.StorageFile])
$stream = Read-Operation ($storageFile.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$bitmap = $null
try {
  if ($stream.Size -ne $bytes.Length) { throw 'The file changed before inspection.' }
  $decoder = Read-Operation ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $max = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension
  if (!$decoder.PixelWidth -or !$decoder.PixelHeight -or $decoder.PixelWidth -gt $max -or $decoder.PixelHeight -gt $max) {
    throw 'The image dimensions exceed the supported OCR limit.'
  }
  $bitmap = Read-Operation ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $reading = Read-Operation ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  $hash = [System.Security.Cryptography.SHA256]::Create()
  try {
    $digest = [BitConverter]::ToString($hash.ComputeHash($bytes)).Replace('-', '').ToLowerInvariant()
    $check = Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256
    if ($check.Hash -ne $digest) { throw 'The file changed during inspection.' }
  }
  finally { $hash.Dispose() }
  [ordered]@{
    adapter = 'rubric-windows-ocr/1'
    source = $file.Name
    sha256 = $digest
    privacy = 'private'
    availability = 'local'
    width = $decoder.PixelWidth
    height = $decoder.PixelHeight
    capturedAt = [DateTime]::UtcNow.ToString('o')
    text = $reading.Text.Substring(0, [Math]::Min(5000, $reading.Text.Length))
    contains = $(if ($Contains) { $reading.Text.IndexOf($Contains, [StringComparison]::OrdinalIgnoreCase) -ge 0 } else {$null})
    limitations = 'OCR output depends on the installed recognition language and image quality. Treat text matches as advisory.'
  } | ConvertTo-Json
} finally {
  if ($bitmap) { $bitmap.Dispose() }
  $stream.Dispose()
}
