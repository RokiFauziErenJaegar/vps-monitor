# ============================================================
#  setup.ps1  -  Pemasang otomatis VPS Monitor
#  Menjalankan: install Node.js (jika belum ada) + npm install + buat .env
#  Cara pakai (klik kanan > Run with PowerShell, atau):
#     powershell -ExecutionPolicy Bypass -File .\setup.ps1
# ============================================================
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

Write-Host "==== VPS Monitor :: Setup ====" -ForegroundColor Cyan

# --- 1. Pastikan Node.js terpasang ---
function Test-Node {
  try { $v = node -v 2>$null; return ($LASTEXITCODE -eq 0 -and $v) } catch { return $false }
}

if (-not (Test-Node)) {
  Write-Host "[1/3] Node.js belum ada. Mengunduh & memasang Node.js LTS..." -ForegroundColor Yellow
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $ver = "v20.18.1"
  $msi = "node-$ver-x64.msi"
  $url = "https://nodejs.org/dist/$ver/$msi"
  $out = Join-Path $env:TEMP $msi
  Write-Host "      Unduh: $url"
  Invoke-WebRequest -Uri $url -OutFile $out -UseBasicParsing
  Write-Host "      Memasang (silent)..."
  Start-Process msiexec.exe -ArgumentList "/i `"$out`" /qn /norestart" -Wait
  # Segarkan PATH pada sesi ini
  $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' +
              [Environment]::GetEnvironmentVariable('Path','User')
  if (-not (Test-Node)) {
    Write-Host "Node terpasang, tetapi PATH belum aktif di sesi ini." -ForegroundColor Yellow
    Write-Host "TUTUP PowerShell ini, buka yang baru, lalu jalankan: npm install ; npm start" -ForegroundColor Yellow
    exit 0
  }
} else {
  Write-Host "[1/3] Node.js sudah ada: $(node -v)" -ForegroundColor Green
}

# --- 2. Buat .env bila belum ada ---
if (-not (Test-Path ".\.env")) {
  Copy-Item ".\.env.example" ".\.env"
  Write-Host "[2/3] File .env dibuat dari contoh." -ForegroundColor Green
  Write-Host "      >> WAJIB ubah AUTH_PASS di .env sebelum dipakai publik! <<" -ForegroundColor Yellow
} else {
  Write-Host "[2/3] File .env sudah ada (dilewati)." -ForegroundColor Green
}

# --- 3. Install dependencies ---
Write-Host "[3/3] Menjalankan npm install..." -ForegroundColor Yellow
npm install
if ($LASTEXITCODE -ne 0) { Write-Host "npm install gagal." -ForegroundColor Red; exit 1 }

Write-Host ""
Write-Host "==== SELESAI ====" -ForegroundColor Cyan
Write-Host "Jalankan aplikasi dengan: " -NoNewline; Write-Host "npm start" -ForegroundColor Green
Write-Host "Lalu buka: http://<IP-VPS>:8080  (login sesuai .env)"
Write-Host "Jangan lupa buka port 8080 di firewall GCP (lihat README)." -ForegroundColor Yellow
