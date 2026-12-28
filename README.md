# Dana Kebun

Aplikasi pencatatan pengajuan, persetujuan, pencairan, dan nota. Daftar pengajuan dan catatan nota disimpan bersama dalam `nota-data.enc.json` yang terenkripsi. File foto dan PDF disimpan di Google Drive.

## Masuk dan menyimpan

1. Masukkan kunci data, username, dan kata sandi akun Nota.
2. OJORA membuka **Pengaturan → Mode simpan** dan memasang fine-grained token GitHub yang dibatasi ke repo `nota-nota` dengan izin **Contents: Read and write**. Pilih **Ingat token di browser ini** saat memasang token, atau klik **Ingat token saat ini** jika token sudah aktif. Salinan terenkripsi bisa dibuka kembali saat OJORA masuk di profil browser yang sama. Pilih **Hapus token** untuk menghapusnya dari browser. Untuk menyiapkan tab editor, OJORA memasang token dengan opsi ingat tidak dicentang, keluar, lalu editor masuk di tab yang sama.
3. Gunakan **Muat ulang data** untuk melihat perubahan terbaru dari perangkat lain.

Admin utama mengelola pengajuan, persetujuan, pencairan, folder induk, dan status akses editor. Editor dapat menambah nota dan mengubah rinciannya. Rincian nota menampilkan akun penginput dan akun terakhir yang mengubahnya. Pilih filter **Pencairan tanpa nota** untuk melihat pencairan yang masih perlu dilengkapi.

Jika editor lupa sandi, OJORA dapat membuka **Pengaturan → Akses admin nota → Reset sandi** pada akun tersebut. Setelah menekan **Buat sandi baru**, salin sandi dari jendela yang terbuka. Sandi baru hanya ditampilkan sampai jendela itu ditutup.

Editor dengan izin simpan aktif dapat memilih **Ganti sandi** di samping tombol **Keluar**, lalu memasukkan sandi saat ini dan sandi pengganti. Panel pengaturan dan token hanya muncul untuk admin utama.

**Unduh Rekap Excel** memakai hasil filter dan pencarian yang terlihat. File berisi lembar rekap pengajuan dan detail nota, serta lembar mutasi kas untuk petty cash. Buka satu pengajuan dan pilih **Unduh Detail Excel** untuk mengunduh laporan khusus pengajuan tersebut.

Pembatasan peran berlaku di aplikasi. Pemegang token tulis juga punya akses langsung ke repo. Admin utama menyiapkan token per perangkat sesuai kebutuhan.

## Tampungan dan pembayaran

Catat saldo awal atau setoran baru melalui **Dana masuk Tampungan**, lalu isi sumber dana, misalnya ALB. Gunakan **Rekening langsung** jika uang dibayar di luar Tampungan. Jika dana sudah disetor ke Tampungan, pilih **Tampungan** saat mencairkan atau membayar.

- **Nota langsung.** Isi penerima dan jalur pembayaran, lalu pilih **Simpan sebagai lunas**. Nota bisa dilampirkan setelah pembayaran dicatat.
- **Borongan.** Isi nilai kontrak dan blok. Setelah persetujuan, cairkan dana sejumlah kebutuhan atau catat pembayaran langsung ke pemborong. Pembayaran bisa dicatat per sesi. Sisa kontrak mengikuti jumlah yang benar-benar dibayar.
- **Petty cash** dan **Dana BBM.** Cairkan dana ke pemegang kas, catat pembayaran satu per satu, lalu kembalikan sisa dana. Tambahan pencairan dapat dicatat pada pengajuan yang sama.
- **Talangan.** Isi **Talangan untuk** saat memakai Tampungan yang akan diganti. Pengembalian sisa dari pencairan terkait mengurangi talangan. Untuk uang pengganti dari rekening atau sumber dana lain, gunakan **Catat pengembalian** pada daftar talangan terbuka.

Nota untuk transaksi baru dapat diunggah sebelum atau setelah pembayaran. Pilih pembayaran terkait bila sudah tersedia, atau tautkan kemudian melalui **Ubah** pada rincian nota. Perubahan lampiran tidak mengubah pembayaran atau saldo yang telah dicatat. OJORA dapat melengkapi nota pada pengajuan lama yang sudah selesai. **Unduh Rekap Dana** berisi saldo Tampungan, mutasi, pemegang dana, talangan, rincian pembayaran dan bukti, serta lembar terpisah untuk borongan, petty cash, Dana BBM, dan nota langsung.

Pengajuan lama masih mengikuti alur sebelumnya. Saldo pembuka Tampungan diisi berdasarkan posisi kas yang sudah diperiksa sebelum mencatat transaksi baru.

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
