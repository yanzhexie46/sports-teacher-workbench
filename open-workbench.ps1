# 打开「体育教师工作台」：先确保本地服务在跑，再用默认浏览器打开
# 由 open-workbench.vbs 静默调用（桌面快捷方式指向 vbs），不弹黑框
$ErrorActionPreference = 'SilentlyContinue'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = 5173
$url  = "http://127.0.0.1:$port/"

function Test-Port([int]$p, [int]$timeoutMs = 400) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $iar = $client.BeginConnect('127.0.0.1', $p, $null, $null)
    if (-not $iar.AsyncWaitHandle.WaitOne($timeoutMs)) { return $false }
    $client.EndConnect($iar)
    return $true
  } catch {
    return $false
  } finally {
    $client.Close()
  }
}

if (-not (Test-Port $port)) {
  $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
  $node = if ($nodeCommand) { $nodeCommand.Source } else { $null }
  if ($node) {
    Start-Process -FilePath $node `
      -ArgumentList "`"$root\serve-dist.mjs`" $port" `
      -WorkingDirectory $root `
      -WindowStyle Hidden
    for ($i = 0; $i -lt 48; $i++) {
      Start-Sleep -Milliseconds 250
      if (Test-Port $port) { break }
    }
  }
}

Start-Process $url

