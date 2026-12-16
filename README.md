# Dana Kebun

Prototipe pencatatan pengajuan, persetujuan, pencairan, dan nota. Buka `index.html` untuk melihat tampilan. Versi ini menyimpan pengajuan di browser masing-masing.

## Petty cash

Buka satu pengajuan dan pilih **Tambah nota**. Isi uraian, tanggal, dan nominal, lalu pilih file dan tekan **Simpan nota ke Drive**. Setelah Drive mengonfirmasi unggahan, aplikasi menambahkan satu baris nota dan memperbarui total terpakai serta sisa dana. Ulangi untuk nota berikutnya, termasuk pada hari berbeda. Ketika semua nota sudah masuk, gunakan **Selesaikan pengajuan**. Pengajuan juga bisa dibuka kembali.

## Google Drive

Salin **satu tautan folder induk** ke pengaturan **Folder induk Google Drive**, lalu klik **Hubungkan folder**. Jika Google meminta izin folder, pilih folder yang sama di pemilih Google. Setelah tersambung, setiap pengajuan baru mendapatkan subfolder `Nota <nomor pengajuan>` saat nota pertama diunggah. Nota berikutnya untuk pengajuan itu masuk ke subfolder yang sama.

Di Google Cloud, aktifkan **Google Drive API** dan **Google Picker API**, lalu buat klien OAuth **Web application**. Daftarkan origin situs, misalnya `https://nama-akun.github.io`. Isi ID klien, nomor proyek, dan API key Picker di `drive-config.js` memakai proyek Google Cloud yang sama. Batasi API key ke Google Picker API dan origin situs serta `https://docs.google.com/*`. Untuk memakai satu folder yang ditetapkan oleh pengelola situs, isi `danaDriveFolderUrl` pada file konfigurasi yang sama.

Untuk uji lokal, jalankan situs melalui HTTP pada localhost dan daftarkan origin lokal beserta portnya. Mode OAuth pengujian memerlukan akun yang diizinkan sebagai pengguna uji. Akun pengunggah harus punya izin menambah file di folder induk. Aplikasi meminta akses `drive.file` saja dan izin berbagi nota mengikuti folder Google Drive.

File PDF, JPG, atau PNG dapat diunggah sampai 100 MiB per nota. Saat koneksi terputus, klik **Simpan nota ke Drive** lagi di tab yang sama dengan file yang sama untuk melanjutkan.

- [Panduan unggah Google Drive](https://developers.google.com/workspace/drive/api/guides/manage-uploads)
- [Izin file Google Drive](https://developers.google.com/workspace/drive/api/guides/manage-sharing)
- [Pengaturan Google Picker](https://developers.google.com/workspace/drive/picker/guides/web-picker)

## GitHub Pages

Salin isi paket, termasuk `.nojekyll`, ke akar repositori. Pada **Settings → Pages**, pilih **Deploy from a branch**, cabang `main`, dan folder `/ (root)`. Halaman akan menampilkan URL setelah publikasi selesai.

Repo berisi kode situs. Pengajuan tersimpan di browser, sedangkan nota yang diunggah langsung tersimpan di akun Drive pengguna. Untuk pemakaian bersama, tambahkan login, database bersama, peran pemohon dan penyetuju, serta kebijakan akses Drive perusahaan.
