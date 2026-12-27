$ErrorActionPreference = 'Stop'

$projRoot = $PSScriptRoot
$sdk = 'D:\antigravity\pocket_scope\.android-sdk'
$buildTools = Join-Path $sdk 'build-tools\34.0.0'
$androidJar = Join-Path $sdk 'platforms\android-34\android.jar'
$aapt2 = Join-Path $buildTools 'aapt2.exe'
$d8 = Join-Path $buildTools 'd8.bat'
$zipalign = Join-Path $buildTools 'zipalign.exe'
$apksigner = Join-Path $buildTools 'apksigner.bat'

$buildDir = Join-Path $projRoot 'build'
$genDir = Join-Path $buildDir 'gen'
$classesDir = Join-Path $buildDir 'classes'
$dexDir = Join-Path $buildDir 'dex'
$resZip = Join-Path $buildDir 'res.zip'
$unsignedApk = Join-Path $buildDir 'sgs-unsigned.apk'
$alignedApk = Join-Path $buildDir 'sgs-aligned.apk'
$finalApk = Join-Path $buildDir 'sanguosha-launcher.apk'
$keystore = Join-Path $buildDir 'debug.keystore'

if (Test-Path $buildDir) {
    Remove-Item -Recurse -Force $buildDir
}
New-Item -ItemType Directory -Force -Path $genDir, $classesDir, $dexDir | Out-Null

# Ensure launcher icons exist from PWA icons
$iconSrc192 = Join-Path $projRoot '..\packages\client\public\icons\icon-192.png'
$iconSrc512 = Join-Path $projRoot '..\packages\client\public\icons\icon-512.png'
$mipmapXxh = Join-Path $projRoot 'res\mipmap-xxhdpi'
$mipmapXxxh = Join-Path $projRoot 'res\mipmap-xxxhdpi'
New-Item -ItemType Directory -Force -Path $mipmapXxh, $mipmapXxxh | Out-Null
Copy-Item -Force $iconSrc192 (Join-Path $mipmapXxh 'ic_launcher.png')
Copy-Item -Force $iconSrc512 (Join-Path $mipmapXxxh 'ic_launcher.png')

Write-Host '[1/6] aapt2 compile resources...'
& $aapt2 compile --dir (Join-Path $projRoot 'res') -o $resZip
if ($LASTEXITCODE -ne 0) { throw 'aapt2 compile failed' }

Write-Host '[2/6] aapt2 link manifest + resources...'
& $aapt2 link -I $androidJar `
    --manifest (Join-Path $projRoot 'AndroidManifest.xml') `
    --java $genDir `
    --auto-add-overlay `
    -o $unsignedApk `
    $resZip
if ($LASTEXITCODE -ne 0) { throw 'aapt2 link failed' }

Write-Host '[3/6] javac compile Java sources...'
$javaFiles = @(
    Get-ChildItem -Recurse -Path (Join-Path $projRoot 'src'), $genDir -Filter '*.java' |
    Select-Object -ExpandProperty FullName
)
& javac -encoding UTF-8 --release 11 -cp $androidJar -d $classesDir $javaFiles
if ($LASTEXITCODE -ne 0) { throw 'javac failed' }

Write-Host '[4/6] d8 convert classes to DEX...'
$classFiles = @(
    Get-ChildItem -Recurse -Path $classesDir -Filter '*.class' |
    Select-Object -ExpandProperty FullName
)
& $d8 --min-api 26 --lib $androidJar --output $dexDir $classFiles
if ($LASTEXITCODE -ne 0) { throw 'd8 failed' }

Write-Host '[5/6] package classes.dex + zipalign...'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open($unsignedApk, [System.IO.Compression.ZipArchiveMode]::Update)
[System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $dexDir 'classes.dex'), 'classes.dex', [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
$zip.Dispose()

& $zipalign -f -p 4 $unsignedApk $alignedApk
if ($LASTEXITCODE -ne 0) { throw 'zipalign failed' }

Write-Host '[6/6] generate debug keystore & sign APK...'
$existingKeystore = Join-Path $env:USERPROFILE '.android\debug.keystore'
if (Test-Path $existingKeystore) {
    $keystore = $existingKeystore
} else {
    $keytoolCmd = Get-Command keytool -ErrorAction SilentlyContinue
    if ($keytoolCmd) {
        $keytool = $keytoolCmd.Source
    } else {
        $keytool = Get-ChildItem 'C:\Program Files\Java' -Recurse -Filter 'keytool.exe' -ErrorAction SilentlyContinue |
            Select-Object -First 1 -ExpandProperty FullName
    }
    if (-not $keytool) { throw 'keytool.exe not found' }
    & $keytool -genkeypair -v -keystore $keystore -storepass android -alias androiddebugkey -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=SGS Online,O=Personal,C=CN' 2>&1 | Out-Null
}
& $apksigner sign --ks $keystore --ks-pass pass:android --key-pass pass:android --out $finalApk $alignedApk
if ($LASTEXITCODE -ne 0) { throw 'apksigner failed' }

& $apksigner verify --print-certs $finalApk | Select-Object -First 3
Write-Host "APK READY: $finalApk ($([math]::Round((Get-Item $finalApk).Length / 1KB, 1)) KB)"
