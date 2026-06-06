# 📊 VPS Monitor

Dashboard pemantau VPS **Google Cloud Compute Engine** secara real-time
(CPU, RAM, disk, jaringan, proses, uptime) **plus pemantau saldo kredit
free trial** Google Cloud.

Dibuat untuk berjalan di VM Windows Server (terdeteksi: `e2-standard-8`,
us-central1-c), tapi jalan juga di Linux/Mac.

---

## ✨ Fitur

- **Metrik real-time** via WebSocket (default tiap 2 detik): beban CPU total &
  per-core, pemakaian RAM, disk, throughput jaringan (▲▼), suhu, daftar proses
  teratas, uptime.
- **Grafik live** CPU & RAM (Chart.js).
- **Pemantau saldo kredit** dengan 2 sumber:
  - **BigQuery** (akurat) — dari billing export resmi Google.
  - **Estimasi** (instan, tanpa setup) — tarif mesin × lama berjalan.
  - Otomatis **fallback** ke estimasi bila BigQuery belum siap.
  - Menampilkan: sisa saldo, terpakai, pemakaian/hari, **perkiraan tanggal
    saldo habis**, dan peringatan warna saat sisa < 14 / < 5 hari.
- **Login** (Basic Auth) untuk akses aman dari IP publik.

---

## 🚀 Cara Pakai (di VPS Windows)

```powershell
# 1. Masuk ke folder proyek
cd "C:\Users\eraportkmerdeka\Downloads\Monitoring VPS"

# 2. Jalankan setup (install Node.js otomatis + dependensi + buat .env)
powershell -ExecutionPolicy Bypass -File .\setup.ps1

# 3. EDIT file .env  -> minimal ganti AUTH_PASS
notepad .env

# 4. Jalankan
npm start
```

Buka di browser: `http://<IP-PUBLIK-VPS>:8080` (login sesuai `.env`).

> Jika setup baru saja memasang Node.js, **tutup PowerShell lalu buka lagi**
> agar PATH aktif, kemudian jalankan `npm install` dan `npm start`.

---

## 🔥 Buka Port di Firewall Google Cloud

Agar dashboard bisa diakses dari luar, izinkan port 8080 (jalankan di Cloud
Shell / komputer dengan gcloud, **ganti** nama sesuai kebutuhan):

```bash
gcloud compute firewall-rules create allow-vps-monitor \
  --allow=tcp:8080 \
  --source-ranges=0.0.0.0/0 \
  --description="VPS Monitor dashboard"
```

> 🔒 Lebih aman: ganti `0.0.0.0/0` dengan IP Anda saja, mis. `--source-ranges=114.x.x.x/32`.
> Atau set `HOST=127.0.0.1` di `.env` dan akses lewat RDP saja.

---

## 💳 Mengaktifkan Mode BigQuery (saldo akurat)

> ⚠️ **Penting:** Tidak ada API Google yang langsung memberi "sisa saldo
> $300". Cara akurat resmi adalah lewat **billing export ke BigQuery**, lalu
> aplikasi ini menghitung sisa = kredit − biaya. Data billing punya jeda
> hingga ~24 jam.

### Langkah:

1. **Aktifkan billing export ke BigQuery**
   Console → *Billing* → *Billing export* → tab *BigQuery export* →
   *Standard usage cost* → **Edit** → pilih/buat dataset (mis. `billing_export`).
   Tunggu hingga muncul tabel `gcp_billing_export_v1_XXXXXX_XXXXXX_XXXXXX`
   (bisa beberapa jam).

2. **Buat Service Account + key**
   ```bash
   gcloud iam service-accounts create vps-monitor \
     --display-name="VPS Monitor"

   # beri akses baca BigQuery (di level project tempat dataset berada)
   gcloud projects add-iam-policy-binding project-9b1f38cb-69b9-450b-a77 \
     --member="serviceAccount:vps-monitor@project-9b1f38cb-69b9-450b-a77.iam.gserviceaccount.com" \
     --role="roles/bigquery.user"

   gcloud projects add-iam-policy-binding project-9b1f38cb-69b9-450b-a77 \
     --member="serviceAccount:vps-monitor@project-9b1f38cb-69b9-450b-a77.iam.gserviceaccount.com" \
     --role="roles/bigquery.dataViewer"

   # buat file kunci
   gcloud iam service-accounts keys create key.json \
     --iam-account=vps-monitor@project-9b1f38cb-69b9-450b-a77.iam.gserviceaccount.com
   ```
   Pindahkan `key.json` ke folder proyek (sudah masuk `.gitignore`).

3. **Isi `.env`:**
   ```env
   BILLING_SOURCE=bigquery
   GCP_PROJECT_ID=project-9b1f38cb-69b9-450b-a77
   BQ_DATASET=billing_export
   BQ_TABLE=gcp_billing_export_v1_XXXXXX_XXXXXX_XXXXXX
   GOOGLE_APPLICATION_CREDENTIALS=./key.json
   CREDIT_TOTAL_USD=300
   ```

4. Restart aplikasi. Badge berubah jadi **"BigQuery · akurat"**.

Selama langkah di atas belum selesai, aplikasi tetap jalan memakai **estimasi**.

---

## ⚙️ Konfigurasi (.env)

| Variabel | Arti |
|---|---|
| `PORT` / `HOST` | Port & alamat bind (`0.0.0.0` publik, `127.0.0.1` lokal). |
| `AUTH_USER` / `AUTH_PASS` | Kredensial login dashboard. **Wajib diubah.** |
| `METRICS_INTERVAL_MS` | Interval refresh metrik (default 2000). |
| `BILLING_REFRESH_MS` | Interval refresh saldo (default 300000 = 5 mnt). |
| `CREDIT_TOTAL_USD` | Total kredit (free trial = 300). |
| `BILLING_SOURCE` | `bigquery` atau `estimate`. |
| `BQ_DATASET` / `BQ_TABLE` | Lokasi tabel billing export. |
| `GOOGLE_APPLICATION_CREDENTIALS` | Path key.json service account. |
| `BILLING_START` | Tanggal mulai hitung biaya (mode estimasi). |
| `RATE_OVERRIDE_USD_PER_HOUR` | Paksa tarif/jam tertentu (opsional). |

---

## 🛠️ Menjalankan sebagai layanan (auto-start)

Agar tetap jalan setelah logout / reboot, opsi termudah dengan **Task
Scheduler** (jalankan di PowerShell sebagai Admin):

```powershell
$action  = New-ScheduledTaskAction -Execute "node.exe" `
  -Argument "src\server.js" `
  -WorkingDirectory "C:\Users\eraportkmerdeka\Downloads\Monitoring VPS"
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -RunLevel Highest
Register-ScheduledTask -TaskName "VPSMonitor" -Action $action `
  -Trigger $trigger -Principal $principal
Start-ScheduledTask -TaskName "VPSMonitor"
```

---

## 📁 Struktur

```
.
├── src/
│   ├── server.js            # Express + WebSocket + Basic Auth
│   ├── config.js            # baca .env
│   ├── pricing.js           # tabel tarif Compute Engine (estimasi)
│   └── collectors/
│       ├── system.js        # metrik CPU/RAM/disk/net (systeminformation)
│       ├── gcpMeta.js       # baca metadata instance GCP
│       └── billing.js       # BigQuery + fallback estimasi
├── public/                  # dashboard (HTML/CSS/JS + Chart.js)
├── setup.ps1                # pemasang otomatis
└── .env.example
```

---

## ❓ Catatan akurasi saldo

- **Estimasi** mengasumsikan VM nyala 24/7 sejak `BILLING_START` dengan tarif
  on-demand publik (e2-standard-8 + lisensi Windows + disk). Cocok untuk
  gambaran cepat; bisa meleset bila VM sering dimatikan atau ada diskon SUD.
- **BigQuery** adalah angka resmi Google (yang menentukan kapan kredit habis),
  hanya tertinggal ~beberapa jam s/d 1 hari.
