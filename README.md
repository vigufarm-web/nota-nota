# Dana Kebun

Aplikasi pencatatan pengajuan, persetujuan, pencairan, dan nota. Daftar pengajuan dan catatan nota disimpan bersama dalam `nota-data.enc.json` yang terenkripsi. File foto dan PDF disimpan di Google Drive.

## Masuk dan menyimpan

1. Masukkan kunci data, username, dan kata sandi akun Nota.
2. OJORA membuka **Pengaturan → Mode simpan** dan memasang fine-grained token GitHub yang dibatasi ke repo `nota-nota` dengan izin **Contents: Read and write**. Untuk menyiapkan tab editor, OJORA memasang token, keluar, lalu editor masuk di tab yang sama. Token tersimpan selama tab tersebut terbuka.
3. Gunakan **Muat ulang data** untuk melihat perubahan terbaru dari perangkat lain.

Admin utama mengelola pengajuan, persetujuan, pencairan, folder induk, dan status akses editor. Editor dapat menambah nota dan mengubah rinciannya. Rincian nota menampilkan akun penginput dan akun terakhir yang mengubahnya. Pilih filter **Pencairan tanpa nota** untuk melihat pencairan yang masih perlu dilengkapi.

**Unduh Rekap Excel** memakai hasil filter dan pencarian yang terlihat. File berisi lembar rekap pengajuan dan detail nota, serta lembar mutasi kas untuk petty cash. Buka satu pengajuan dan pilih **Unduh Detail Excel** untuk mengunduh laporan khusus pengajuan tersebut.

Pembatasan peran berlaku di aplikasi. Pemegang token tulis juga punya akses langsung ke repo. Admin utama menyiapkan token per perangkat sesuai kebutuhan.

## Petty cash

Pilih jenis **Petty cash** saat membuat pengajuan. Untuk catatan lama, OJORA dapat memilih **Jadikan petty cash**. Setelah pencairan awal, OJORA bisa menggunakan **Dana masuk** untuk mencatat penambahan kas berikutnya dalam pengajuan yang sama. **Lihat mutasi kas** menampilkan saldo awal dari pencairan, setiap tambahan dana, pengeluaran dari nota, dan saldo berjalan.

Buka pengajuan dan pilih **Tambah nota**. Isi uraian, tanggal, dan nominal, lalu pilih file dan tekan **Simpan nota ke Drive**. Setiap nota yang tersimpan menambah pengeluaran dan memperbarui saldo. Ketika semua nota sudah masuk, OJORA dapat menggunakan **Selesaikan pengajuan**. Pengajuan juga bisa dibuka kembali.

## Google Drive

Admin utama menetapkan **satu tautan folder induk** di pengaturan **Folder induk Google Drive**. Editor dapat memakai **Hubungkan Google Drive** di form **Tambah nota** jika Google meminta izin. Pilih folder induk yang sudah ditetapkan di pemilih Google. Setiap pengajuan mendapatkan subfolder `Nota <nomor pengajuan>` saat nota pertama diunggah. Nota berikutnya masuk ke subfolder yang sama.

Di Google Cloud, aktifkan **Google Drive API** dan **Google Picker API**, lalu buat klien OAuth **Web application**. Daftarkan origin situs, misalnya `https://nama-akun.github.io`. Isi ID klien, nomor proyek, dan API key Picker di `drive-config.js` memakai proyek Google Cloud yang sama. Batasi API key ke Google Picker API dan origin situs serta `https://docs.google.com/*`. Untuk memakai satu folder yang ditetapkan oleh pengelola situs, isi `danaDriveFolderUrl` pada file konfigurasi yang sama.

Untuk uji lokal, jalankan situs melalui HTTP pada localhost dan daftarkan origin lokal beserta portnya. Mode OAuth pengujian memerlukan akun yang diizinkan sebagai pengguna uji. Akun pengunggah harus punya izin menambah file di folder induk. Aplikasi meminta akses `drive.file` saja dan izin berbagi nota mengikuti folder Google Drive.

File PDF, JPG, atau PNG dapat diunggah sampai 100 MiB per nota. Saat koneksi terputus, klik **Simpan nota ke Drive** lagi di tab yang sama dengan file yang sama untuk melanjutkan.

- [Panduan unggah Google Drive](https://developers.google.com/workspace/drive/api/guides/manage-uploads)
- [Izin file Google Drive](https://developers.google.com/workspace/drive/api/guides/manage-sharing)
- [Pengaturan Google Picker](https://developers.google.com/workspace/drive/picker/guides/web-picker)

## GitHub Pages

Salin isi paket, termasuk `.nojekyll`, ke akar repositori. Pada **Settings → Pages**, pilih **Deploy from a branch**, cabang `main`, dan folder `/ (root)`. Halaman akan menampilkan URL setelah publikasi selesai.

Repositori ini memuat kode situs dan daftar pengajuan terenkripsi. Simpan kunci data secara terpisah dari repo dan berikan kepada pengguna Nota yang diizinkan.
