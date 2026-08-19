$ErrorActionPreference = "Stop"

$dashboardRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$healthUri = "http://127.0.0.1:4173/health"

try {
    $health = Invoke-RestMethod -Uri $healthUri -Method Get -TimeoutSec 1
    if ($health.ok -eq $true) {
        Write-Output "Pixel Agent HQ is already healthy on port 4173."
        exit 0
    }
} catch {
    # A missing listener is the normal startup path.
}

$nodePath = (Get-Command node -ErrorAction Stop).Source
$process = Start-Process `
    -FilePath $nodePath `
    -ArgumentList "server.mjs" `
    -WorkingDirectory $dashboardRoot `
    -WindowStyle Hidden `
    -PassThru

$deadline = [DateTime]::UtcNow.AddSeconds(10)
do {
    Start-Sleep -Milliseconds 200
    if ($process.HasExited) {
        throw "Pixel Agent HQ exited during startup with code $($process.ExitCode)."
    }
    try {
        $health = Invoke-RestMethod -Uri $healthUri -Method Get -TimeoutSec 1
        if ($health.ok -eq $true) {
            Write-Output "Pixel Agent HQ started in the background (PID $($process.Id))."
            exit 0
        }
    } catch {
        # Keep polling until the bounded deadline.
    }
} while ([DateTime]::UtcNow -lt $deadline)

throw "Pixel Agent HQ did not become healthy within 10 seconds."
