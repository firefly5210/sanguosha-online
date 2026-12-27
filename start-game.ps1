param(
    [ValidateSet('', '1', '2')]
    [string]$Mode = '',
    [switch]$CheckOnly
)

$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try { $Host.UI.RawUI.WindowTitle = '在线联机三国杀 V1 — 本地 / 公网开黑启动器' } catch {}

Set-Location -LiteralPath $PSScriptRoot

$port = if ($env:PORT) { $env:PORT } else { '3000' }
$localUrl = "http://localhost:$port"
$healthUrl = "http://127.0.0.1:$port/healthz"

function Get-GameServerHealth {
    try {
        $resp = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 $healthUrl -ErrorAction Stop
        if ($resp.StatusCode -ne 200) { return $null }
        return ($resp.Content | ConvertFrom-Json)
    } catch {
        return $null
    }
}

function Test-GameServerHealthy {
    return ($null -ne (Get-GameServerHealth))
}

function Get-LatestServerBuildEpochMs {
    $distDirs = @(
        (Join-Path $PSScriptRoot 'packages\shared\dist'),
        (Join-Path $PSScriptRoot 'packages\engine\dist'),
        (Join-Path $PSScriptRoot 'packages\server\dist')
    )
    $latest = [int64]0
    foreach ($dir in $distDirs) {
        if (-not (Test-Path -LiteralPath $dir)) { continue }
        $files = Get-ChildItem -LiteralPath $dir -Recurse -File -Filter '*.js' -ErrorAction SilentlyContinue |
            Where-Object { $_.FullName -notmatch '[\\/]__tests__[\\/]' }
        foreach ($f in $files) {
            $ms = [int64]([DateTimeOffset]$f.LastWriteTimeUtc).ToUnixTimeMilliseconds()
            if ($ms -gt $latest) { $latest = $ms }
        }
    }
    return $latest
}

function Stop-StaleGameServerIfNeeded {
    $health = Get-GameServerHealth
    if ($null -eq $health) { return $false }

    $latestBuildMs = Get-LatestServerBuildEpochMs
    $runningStartedAt = $null
    if ($health.PSObject.Properties.Name -contains 'startedAt' -and $null -ne $health.startedAt) {
        $runningStartedAt = [int64]$health.startedAt
    }

    $isStale = ($null -eq $runningStartedAt) -or ($latestBuildMs -gt $runningStartedAt)
    if (-not $isStale) {
        return $true
    }

    Write-Host '[提示] 检测到后台运行着旧版本游戏服务，正在自动重启以加载最新代码...' -ForegroundColor Yellow

    $stopped = $false
    if ($health.PSObject.Properties.Name -contains 'pid' -and $health.pid) {
        try {
            Stop-Process -Id ([int]$health.pid) -Force -ErrorAction Stop
            $stopped = $true
        } catch {}
    }

    if (-not $stopped) {
        try {
            $listeners = Get-NetTCPConnection -LocalPort ([int]$port) -State Listen -ErrorAction SilentlyContinue
            foreach ($conn in $listeners) {
                if ($conn.OwningProcess -gt 0) {
                    $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
                    if ($proc -and $proc.ProcessName -eq 'node') {
                        Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
                        $stopped = $true
                    }
                }
            }
        } catch {}
    }

    if (-not $stopped) {
        try {
            $procs = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
                Where-Object { $_.CommandLine -match 'packages[\\/]server[\\/]dist[\\/]index\.js' }
            foreach ($p in $procs) {
                Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
                $stopped = $true
            }
        } catch {}
    }

    if ($stopped) {
        for ($i = 0; $i -lt 20; $i++) {
            Start-Sleep -Milliseconds 150
            if (-not (Test-GameServerHealthy)) { break }
        }
    }
    return (Test-GameServerHealthy)
}

function Get-LanEndpoints {
    $realLan = @()
    $virtualLan = @()
    try {
        $configs = Get-NetIPConfiguration -ErrorAction SilentlyContinue
        foreach ($cfg in $configs) {
            if (-not $cfg.IPv4Address) { continue }
            $alias = [string]$cfg.InterfaceAlias
            $desc = [string]$cfg.InterfaceDescription
            $hasGw = ($null -ne $cfg.IPv4DefaultGateway)

            foreach ($addr in $cfg.IPv4Address) {
                $ip = [string]$addr.IPAddress
                if (-not $ip -or $ip -like '127.*' -or $ip -like '169.254.*') { continue }

                if ($alias -like '*UU*' -or $desc -like '*UU Lanplay*') {
                    $virtualLan += [pscustomobject]@{
                        Kind  = 'UU 虚拟局域网'
                        Alias = $alias
                        Ip    = $ip
                        HasGw = $hasGw
                    }
                    continue
                }

                $isVirtual =
                    $alias -match 'VMware|Virtual|vEthernet|Meta|Tunnel|Wintun|TAP|Bluetooth|蓝牙' -or
                    $desc -match 'VMware|Virtual|vEthernet|Meta Tunnel|Wintun|TAP-Windows|TAP-Win32|Bluetooth' -or
                    $ip -like '198.18.*'

                if (-not $isVirtual) {
                    $realLan += [pscustomobject]@{
                        Kind  = '局域网（同 Wi-Fi / 有线）'
                        Alias = $alias
                        Ip    = $ip
                        HasGw = $hasGw
                    }
                }
            }
        }
    } catch {}

    # Sort real LAN adapters with a default gateway first (true Wi-Fi / Ethernet)
    $realLan = @($realLan | Sort-Object -Property @{ Expression = { -not $_.HasGw } }, Alias)
    return [pscustomobject]@{
        RealLan    = $realLan
        VirtualLan = $virtualLan
    }
}

function Get-DefaultOpenUrl {
    param([string]$Port)

    $endpoints = Get-LanEndpoints
    if ($endpoints.VirtualLan.Count -gt 0) {
        return "http://$($endpoints.VirtualLan[0].Ip):$Port"
    }
    if ($endpoints.RealLan.Count -gt 0) {
        return "http://$($endpoints.RealLan[0].Ip):$Port"
    }
    return "http://localhost:$Port"
}

function Show-LanEndpoints {
    param([string]$Port)

    $openUrl = Get-DefaultOpenUrl -Port $Port
    Write-Host "[默认打开] $openUrl  （房间内「复制邀请链接」会直接带此地址）" -ForegroundColor Green
    Write-Host "[本机备用] http://localhost:$Port" -ForegroundColor DarkGray
    $endpoints = Get-LanEndpoints
    foreach ($ep in $endpoints.RealLan) {
        Write-Host "[局域网 - $($ep.Alias)] http://$($ep.Ip):$Port  （同 Wi-Fi / 有线好友访问）" -ForegroundColor Cyan
    }
    foreach ($ep in $endpoints.VirtualLan) {
        Write-Host "[虚拟局域网 - $($ep.Alias)] http://$($ep.Ip):$Port  （UU 云联机好友访问）" -ForegroundColor Magenta
    }
    if ($endpoints.RealLan.Count -eq 0 -and $endpoints.VirtualLan.Count -eq 0) {
        Write-Host '[提示] 未自动识别到局域网 IP，可在终端输入 ipconfig 查看 IPv4 地址。' -ForegroundColor Yellow
    }
}

function Ensure-CloudflaredBinary {
    $cmd = Get-Command cloudflared -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }

    $toolsDir = Join-Path $PSScriptRoot 'tools'
    $localExe = Join-Path $toolsDir 'cloudflared.exe'
    if (Test-Path $localExe) { return $localExe }

    Write-Host '[公网穿透] 未检测到 cloudflared，正在自动下载 Cloudflare 官方便携版...' -ForegroundColor Cyan
    New-Item -ItemType Directory -Force -Path $toolsDir | Out-Null
    $dlUrl = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe'
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -Uri $dlUrl -OutFile $localExe -UseBasicParsing -ErrorAction Stop
        if (Test-Path $localExe) {
            Write-Host "[公网穿透] 下载完成：$localExe" -ForegroundColor Green
            return $localExe
        }
    } catch {
        Write-Host "[警告] 直接下载 cloudflared 失败：$($_.Exception.Message)" -ForegroundColor Yellow
        Write-Host '[提示] 正在尝试通过 winget 安装 Cloudflare.cloudflared ...' -ForegroundColor Cyan
        if (Get-Command winget -ErrorAction SilentlyContinue) {
            & winget install --id Cloudflare.cloudflared -e --accept-source-agreements --accept-package-agreements
            $cmd2 = Get-Command cloudflared -ErrorAction SilentlyContinue
            if ($cmd2) { return $cmd2.Source }
        }
    }
    return $null
}

Write-Host '========================================================' -ForegroundColor Yellow
Write-Host '          在线联机三国杀 V1 — 启动与开黑中心' -ForegroundColor Yellow
Write-Host '========================================================' -ForegroundColor Yellow
Write-Host ''

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host '[错误] 未检测到 Node.js，请先安装 Node.js 20+。' -ForegroundColor Red
    Read-Host '按回车键退出'
    exit 1
}

$serverEntry = Join-Path $PSScriptRoot 'packages\server\dist\index.js'
$clientEntry = Join-Path $PSScriptRoot 'packages\client\dist\index.html'

if (-not (Test-Path $serverEntry) -or -not (Test-Path $clientEntry)) {
    Write-Host '[提示] 检测到尚未构建产物，正在自动执行 pnpm build ...' -ForegroundColor Cyan
    & pnpm build
    if ($LASTEXITCODE -ne 0) {
        Write-Host '[错误] 构建失败，请检查上方日志。' -ForegroundColor Red
        Read-Host '按回车键退出'
        exit 1
    }
}

if ($CheckOnly) {
    Write-Host '[自检通过] 启动器（模式 1 本地 / 模式 2 公网穿透）与构建产物均就绪。' -ForegroundColor Green
    exit 0
}

if (-not $Mode) {
    Write-Host '  [1] 本地 / 局域网模式（默认直接回车，单人打 AI 或同 Wi-Fi 联机）' -ForegroundColor Green
    Write-Host '  [2] 一键公网穿透开黑（自动生成免费 HTTPS 公网链接发给远程好友）' -ForegroundColor Cyan
    Write-Host ''
    $choice = Read-Host '请选择启动模式 [1/2，默认 1]'
    if ([string]::IsNullOrWhiteSpace($choice)) { $choice = '1' }
    $Mode = $choice.Trim()
}

if ($Mode -ne '1' -and $Mode -ne '2') {
    Write-Host "[提示] 未识别的选项 '$Mode'，默认按模式 1（本地模式）启动。" -ForegroundColor Yellow
    $Mode = '1'
}

# ============================================================================
# Mode 1: Local / LAN Mode
# ============================================================================
if ($Mode -eq '1') {
    $openUrl = Get-DefaultOpenUrl -Port $port
    if (Stop-StaleGameServerIfNeeded) {
        $health = Get-GameServerHealth
        $pidInfo = if ($health -and $health.pid) { "（PID: $($health.pid)）" } else { '' }
        Write-Host "[提示] 最新版游戏服务已在后台运行$pidInfo，正在为你打开浏览器..." -ForegroundColor Green
        Write-Host ''
        Show-LanEndpoints -Port $port
        Write-Host ''
        Write-Host '[保持打开] 本窗口不会自动关闭，方便你随时查看局域网地址（按回车关闭本窗口，后台服务会继续运行）。' -ForegroundColor DarkGray
        Start-Process $openUrl
        Read-Host '按回车键关闭本窗口'
        exit 0
    }

    Show-LanEndpoints -Port $port
    Write-Host '[提示] 2 秒后将自动打开浏览器；关闭此窗口即可停止服务。' -ForegroundColor DarkGray
    Write-Host ''

    Start-Process powershell -WindowStyle Hidden -ArgumentList @(
        '-NoProfile',
        '-Command',
        "Start-Sleep -Seconds 2; Start-Process '$openUrl'"
    )

    $env:PORT = $port
    & node $serverEntry
    $exitCode = $LASTEXITCODE
    if ($exitCode -ne 0) {
        Write-Host "[错误] 服务异常退出（退出码：$exitCode）。" -ForegroundColor Red
        Read-Host '按回车键退出'
        exit $exitCode
    }
    exit 0
}

# ============================================================================
# Mode 2: Public Auto-Tunnel Multiplayer Mode (Cloudflare Quick Tunnel)
# ============================================================================
$cfExe = Ensure-CloudflaredBinary
if (-not $cfExe) {
    Write-Host ''
    Write-Host '[错误] 无法获取 cloudflared，请检查网络连接，或手动下载 cloudflared-windows-amd64.exe 放到本目录 tools\cloudflared.exe 后重试。' -ForegroundColor Red
    Read-Host '按回车键退出'
    exit 1
}

$nodeProc = $null
$tunnelProc = $null
$logFile = Join-Path $env:TEMP ("sgs-cloudflared-" + [Guid]::NewGuid().ToString('N') + ".log")

try {
    if (-not (Stop-StaleGameServerIfNeeded)) {
        Write-Host "[1/2] 正在后台启动本地三国杀服务端（端口 $port）..." -ForegroundColor Green
        $env:PORT = $port
        $nodeProc = Start-Process -FilePath 'node' -ArgumentList @($serverEntry) -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
        $ready = $false
        for ($i = 0; $i -lt 30; $i++) {
            Start-Sleep -Milliseconds 300
            if (Test-GameServerHealthy) { $ready = $true; break }
            if ($nodeProc.HasExited) { break }
        }
        if (-not $ready) {
            Write-Host '[错误] 本地服务启动失败，请改用模式 1 查看错误日志。' -ForegroundColor Red
            Read-Host '按回车键退出'
            exit 1
        }
        Write-Host "[1/2] 本地服务已就绪：$localUrl" -ForegroundColor Green
    } else {
        Write-Host "[1/2] 检测到本地服务已在运行：$localUrl" -ForegroundColor Green
    }

    Write-Host '[2/2] 正在建立 Cloudflare 公网 HTTPS 隧道，请稍候 3~8 秒...' -ForegroundColor Cyan
    $tunnelProc = Start-Process -FilePath $cfExe -ArgumentList @('tunnel', '--url', "http://127.0.0.1:$port", '--no-autoupdate', '--logfile', $logFile) -WindowStyle Hidden -PassThru

    $publicUrl = $null
    for ($i = 0; $i -lt 80; $i++) {
        Start-Sleep -Milliseconds 300
        if (Test-Path $logFile) {
            $content = Get-Content -LiteralPath $logFile -Raw -ErrorAction SilentlyContinue
            if ($content -match 'https://[a-zA-Z0-9-]+\.trycloudflare\.com') {
                $publicUrl = $Matches[0]
                break
            }
        }
        if ($tunnelProc.HasExited) { break }
    }

    if (-not $publicUrl) {
        Write-Host '[错误] 未能在预期时间内获取到公网隧道地址，请检查网络环境或稍后重试。' -ForegroundColor Red
        if (Test-Path $logFile) {
            Write-Host '--- cloudflared 日志 ---' -ForegroundColor DarkGray
            Get-Content -LiteralPath $logFile -Tail 20
        }
        Read-Host '按回车键退出'
        exit 1
    }

    try { Set-Clipboard -Value $publicUrl } catch {}

    Write-Host ''
    Write-Host '========================================================' -ForegroundColor Green
    Write-Host "  公网开黑地址：$publicUrl" -ForegroundColor Yellow
    Write-Host '  （已自动复制到剪贴板，并正在用浏览器为你打开！）' -ForegroundColor Green
    Write-Host '========================================================' -ForegroundColor Green
    Write-Host ''
    Write-Host '开黑用法：' -ForegroundColor Cyan
    Write-Host '  1. 在刚才弹出的公网网页里点「创建房间」' -ForegroundColor White
    Write-Host '  2. 点房间顶部的「复制邀请链接」发给微信/QQ 好友' -ForegroundColor White
    Write-Host '  3. 好友手机或电脑点开链接即可直接进房联机！' -ForegroundColor White
    Write-Host ''
    Write-Host '[保持运行中] 玩完请直接按 Ctrl+C 或关闭本窗口，将自动关闭隧道与本地服。' -ForegroundColor DarkGray

    Start-Process $publicUrl

    while (-not $tunnelProc.HasExited) {
        Start-Sleep -Seconds 1
    }
} finally {
    if ($tunnelProc -and -not $tunnelProc.HasExited) {
        try { Stop-Process -Id $tunnelProc.Id -Force -ErrorAction SilentlyContinue } catch {}
    }
    if ($nodeProc -and -not $nodeProc.HasExited) {
        try { Stop-Process -Id $nodeProc.Id -Force -ErrorAction SilentlyContinue } catch {}
    }
    if (Test-Path $logFile) {
        Remove-Item -LiteralPath $logFile -Force -ErrorAction SilentlyContinue
    }
}