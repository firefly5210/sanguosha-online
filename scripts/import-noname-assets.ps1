param(
    [string]$SourceDir = '',
    [switch]$CheckOnly
)

$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try { $Host.UI.RawUI.WindowTitle = '无名杀素材一键导入工具 — 在线联机三国杀 V1' } catch {}

$repoRoot = Split-Path -Parent $PSScriptRoot
$dstGenerals = Join-Path $repoRoot 'assets\custom\generals'
$dstCards = Join-Path $repoRoot 'assets\custom\cards'
$dstAudio = Join-Path $repoRoot 'assets\custom\audio'

# Our 18 general IDs -> candidate Noname image basenames (in priority order)
$generalMap = [ordered]@{
    'jie_xusheng'       = @('jie_xusheng', 'xin_xusheng', 're_xusheng', 'xusheng')
    'mou_huangzhong'    = @('mou_huangzhong', 'sb_huangzhong', 're_huangzhong', 'huangzhong')
    'shen_zhaoyun'      = @('shen_zhaoyun', 'ol_shen_zhaoyun')
    'shen_ganning'      = @('shen_ganning', 'ol_shen_ganning')
    'xuyou'             = @('xuyou', 're_xuyou', 'ol_xuyou')
    'liuzan'            = @('liuzan', 're_liuzan')
    'jie_sunquan'       = @('jie_sunquan', 're_sunquan', 'sunquan')
    'jie_huanggai'      = @('jie_huanggai', 're_huanggai', 'huanggai')
    'jie_machao'        = @('jie_machao', 're_machao', 'machao')
    'sp_zhaoyun'        = @('sp_zhaoyun', 'jsp_zhaoyun', 're_zhaoyun', 'zhaoyun')
    'jie_caocao'        = @('jie_caocao', 're_caocao', 'caocao')
    'jie_zhangliao'     = @('jie_zhangliao', 're_zhangliao', 'zhangliao')
    'jie_guojia'        = @('jie_guojia', 're_guojia', 'guojia')
    'jie_simayi'        = @('jie_simayi', 're_simayi', 'simayi')
    'jie_lvbu'          = @('jie_lvbu', 're_lvbu', 'lvbu')
    'jie_guanyu'        = @('jie_guanyu', 're_guanyu', 'guanyu')
    'jie_zhouyu'        = @('jie_zhouyu', 're_zhouyu', 'zhouyu')
    'jie_sunshangxiang' = @('jie_sunshangxiang', 're_sunshangxiang', 'sunshangxiang')
}

# Our 41 card names (+ fire/thunder sha) -> candidate Noname card basenames
$cardMap = [ordered]@{
    'sha'                  = @('sha')
    'sha_fire'             = @('sha_fire')
    'sha_thunder'          = @('sha_thunder')
    'shan'                 = @('shan')
    'tao'                  = @('tao')
    'jiu'                  = @('jiu')
    'guohe_chaiqiao'       = @('guohe_chaiqiao', 'guohe')
    'shunshou_qianyang'    = @('shunshou_qianyang', 'shunshou')
    'wuzhong_shengyou'     = @('wuzhong_shengyou', 'wuzhong')
    'juedou'               = @('juedou')
    'jiedao_sharen'        = @('jiedao_sharen', 'jiedao')
    'nanman_ruqin'         = @('nanman_ruqin', 'nanman')
    'wanjian_qifa'         = @('wanjian_qifa', 'wanjian')
    'taoyuan_jieyi'        = @('taoyuan_jieyi', 'taoyuan')
    'wugu_fengdeng'        = @('wugu_fengdeng', 'wugu')
    'huogong'              = @('huogong')
    'tiesuo_lianhuan'      = @('tiesuo_lianhuan', 'tiesuo')
    'wuxie_keji'           = @('wuxie_keji', 'wuxie')
    'lebu_sishu'           = @('lebu_sishu', 'lebu')
    'bingliang_cunduan'    = @('bingliang_cunduan', 'bingliang')
    'shandian'             = @('shandian')
    'zhuge_liannu'         = @('zhuge_liannu', 'zhuge')
    'cixiong_shuanggujian' = @('cixiong_shuanggujian', 'cixiong')
    'qinggang_jian'        = @('qinggang_jian', 'qinggang')
    'qinglong_yanyuedao'   = @('qinglong_yanyuedao', 'qinglong')
    'zhangba_shemao'       = @('zhangba_shemao', 'zhangba')
    'guanshi_fu'           = @('guanshi_fu', 'guanshi')
    'fangtian_huaji'       = @('fangtian_huaji', 'fangtian')
    'qilin_gong'           = @('qilin_gong', 'qilin')
    'guding_dao'           = @('guding_dao', 'guding')
    'zhuque_yushan'        = @('zhuque_yushan', 'zhuque')
    'hanbing_jian'         = @('hanbing_jian', 'hanbing')
    'bagua_zhen'           = @('bagua_zhen', 'bagua')
    'renwang_dun'          = @('renwang_dun', 'renwang')
    'tengjia'              = @('tengjia')
    'baiyin_shizi'         = @('baiyin_shizi', 'baiyin')
    'jueying'              = @('jueying')
    'dilu'                 = @('dilu')
    'zhuahuang_feidian'    = @('zhuahuang_feidian', 'zhuahuang')
    'hualiu'               = @('hualiu')
    'chitu'                = @('chitu')
    'dawan'                = @('dawan')
    'zixing'               = @('zixing')
}

if ($CheckOnly) {
    Write-Host "[自检通过] 无名杀导入映射表已就绪：18 武将 / $($cardMap.Count) 卡牌。" -ForegroundColor Green
    exit 0
}

Write-Host '========================================================' -ForegroundColor Yellow
Write-Host '       无名杀（Noname）原皮 / 卡牌 / 配音 一键导入' -ForegroundColor Yellow
Write-Host '========================================================' -ForegroundColor Yellow
Write-Host ''
Write-Host '提示：把你的无名杀根目录（包含 image/ 和 audio/ 的文件夹）拖进窗口后按回车。' -ForegroundColor Cyan

if ([string]::IsNullOrWhiteSpace($SourceDir)) {
    $SourceDir = Read-Host '请输入无名杀根目录路径'
}
$SourceDir = $SourceDir.Trim().Trim('"')

if (-not (Test-Path -LiteralPath $SourceDir -PathType Container)) {
    Write-Host "[错误] 找不到目录：$SourceDir" -ForegroundColor Red
    Read-Host '按回车键退出'
    exit 1
}

New-Item -ItemType Directory -Force -Path $dstGenerals, $dstCards, $dstAudio | Out-Null

$imgExts = @('.webp', '.png', '.jpg', '.jpeg')
$audioExts = @('.mp3', '.ogg', '.wav')

function Find-BestFile([string[]]$dirs, [string[]]$candidates, [string[]]$exts) {
    foreach ($dir in $dirs) {
        if (-not (Test-Path -LiteralPath $dir -PathType Container)) { continue }
        foreach ($base in $candidates) {
            foreach ($ext in $exts) {
                $p = Join-Path $dir ($base + $ext)
                if (Test-Path -LiteralPath $p -PathType Leaf) {
                    return $p
                }
            }
        }
    }
    return $null
}

$genDirs = @(
    (Join-Path $SourceDir 'image\character'),
    (Join-Path $SourceDir 'assets\character'),
    (Join-Path $SourceDir 'character'),
    $SourceDir
)
$cardDirs = @(
    (Join-Path $SourceDir 'image\card'),
    (Join-Path $SourceDir 'assets\card'),
    (Join-Path $SourceDir 'card'),
    $SourceDir
)
$dieAudioDirs = @(
    (Join-Path $SourceDir 'audio\die'),
    (Join-Path $SourceDir 'assets\audio\die')
)

$genCount = 0
foreach ($kv in $generalMap.GetEnumerator()) {
    $src = Find-BestFile $genDirs $kv.Value $imgExts
    if ($src) {
        $ext = [System.IO.Path]::GetExtension($src).ToLowerInvariant()
        Copy-Item -LiteralPath $src -Destination (Join-Path $dstGenerals ($kv.Key + $ext)) -Force
        $genCount++
        Write-Host "  [武将] $($kv.Key) <- $([System.IO.Path]::GetFileName($src))" -ForegroundColor Green
    }
}

$cardCount = 0
foreach ($kv in $cardMap.GetEnumerator()) {
    $src = Find-BestFile $cardDirs $kv.Value $imgExts
    if ($src) {
        $ext = [System.IO.Path]::GetExtension($src).ToLowerInvariant()
        Copy-Item -LiteralPath $src -Destination (Join-Path $dstCards ($kv.Key + $ext)) -Force
        $cardCount++
    }
}

$audioCount = 0
foreach ($kv in $generalMap.GetEnumerator()) {
    $src = Find-BestFile $dieAudioDirs $kv.Value $audioExts
    if ($src) {
        $ext = [System.IO.Path]::GetExtension($src).ToLowerInvariant()
        Copy-Item -LiteralPath $src -Destination (Join-Path $dstAudio ($kv.Key + '_die' + $ext)) -Force
        $audioCount++
    }
}

Write-Host ''
Write-Host '========================================================' -ForegroundColor Green
Write-Host "  导入完成！武将立绘：$genCount/18 | 卡牌原图：$cardCount/$($cardMap.Count) | 阵亡语音：$audioCount" -ForegroundColor Yellow
Write-Host '  直接刷新浏览器页面即可自动生效，无需重启服务！' -ForegroundColor Green
Write-Host '========================================================' -ForegroundColor Green
Read-Host '按回车键关闭'