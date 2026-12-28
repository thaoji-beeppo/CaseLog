# CaseLog

Aplikasi Android buat log case (issue, kapan terjadi, resolusi) plus vault IP dan password.

## Build di GitHub
1. Buat repo **private**, misalnya `CaseLog`.
2. Settings > Secrets and variables > Actions > New repository secret. Buat dua, isinya dari folder `CaseLog-kunci`:
   - `CASELOG_KEYSTORE`: isi file `secret-CASELOG_KEYSTORE.txt`
   - `CASELOG_KEY_PASSWORD`: isi file `secret-CASELOG_KEY_PASSWORD.txt`
3. Upload semua isi folder ini, termasuk `.github`. Build jalan otomatis.
4. Buka tab Actions > run terbaru > Artifacts. File-nya langsung `CaseLog-v1.5.N.apk`, bukan zip.

## Versi
`VERSION` di `version.properties` ditambah nomor build GitHub, contoh `1.5.7`. Tiap upload perubahan otomatis naik.
Untuk perubahan besar, naikkan `VERSION` (1.5 jadi 1.6). Jangan pernah diturunkan, nanti APK ditolak HP.

Gradle 9.9.4, Android Gradle Plugin 9.5.3, compileSdk 37.

## Keamanan
- Tidak minta izin internet. Backup otomatis Android dimatikan, screenshot diblokir.
- Semua data dienkripsi AES-256-GCM. Kuncinya dibungkus PIN (PBKDF2) dan Android Keystore.
- Vault tidak pernah ikut export case. IP dan password yang tertulis di isi case disensor saat export (bisa dimatikan). Foto tidak disensor.
- Backup berisi semuanya TERMASUK vault, dikunci password backup. Jangan dibagikan sebagai laporan case.

## Folder CaseLog-kunci (di luar folder ini)
Kunci tanda tangan APK. Wajib disimpan: tanpa ini, versi baru tidak bisa dipasang menimpa versi lama. Jangan di-upload ke repo.

## Library
jsPDF (MIT), fflate (MIT), subset font DejaVu.
