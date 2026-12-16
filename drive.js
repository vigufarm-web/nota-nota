"use strict";

window.parseDanaDriveFolder = function parseDanaDriveFolder(value) {
  let url;
  try { url = new URL(value.trim()); }
  catch { throw new Error("Masukkan tautan folder Google Drive yang lengkap."); }
  const match = /^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]+)\/?$/.exec(url.pathname);
  if (url.origin !== "https://drive.google.com" || url.username || url.password || !match) {
    throw new Error("Gunakan tautan folder Google Drive.");
  }
  const id = match[1];
  const key = url.searchParams.get("resourcekey");
  if (key && !/^[A-Za-z0-9_-]+$/.test(key)) throw new Error("Kunci tautan folder tidak valid.");
  return { id, key, url: `https://drive.google.com/drive/folders/${id}${key ? `?resourcekey=${key}` : ""}` };
};

window.createDanaDrive = function createDanaDrive(rawClientId, { apiKey, projectNumber } = {}) {
  const clientId = rawClientId?.trim();
  const configured = Boolean(clientId);
  const sessions = new Map();
  const accepted = ["application/pdf", "image/jpeg", "image/png"];
  const chunkSize = 4 * 1024 * 1024;
  const limit = 100 * 1024 * 1024;
  let libraryReady = false;
  let libraryFailed = false;
  let pickerReady = false;
  let pickerFailed = false;
  let token = null;
  let expiry = 0;

  if (configured) {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.addEventListener("load", () => { libraryReady = true; });
    script.addEventListener("error", () => { libraryFailed = true; });
    document.head.append(script);
  }
  if (configured && apiKey && /^\d+$/.test(projectNumber ?? "")) {
    const script = document.createElement("script");
    script.src = "https://apis.google.com/js/api.js";
    script.async = true;
    script.addEventListener("load", () => {
      gapi.load("picker", { callback: () => { pickerReady = true; }, onerror: () => { pickerFailed = true; } });
    });
    script.addEventListener("error", () => { pickerFailed = true; });
    document.head.append(script);
  }

  function authorize() {
    if (token && expiry > Date.now()) return Promise.resolve(token);
    if (!libraryReady) {
      const message = libraryFailed
        ? "Layanan masuk Google gagal dimuat. Muat ulang halaman untuk mencoba lagi."
        : "Layanan masuk Google sedang dimuat. Klik Unggah lagi.";
      return Promise.reject(new Error(message));
    }
    return new Promise((resolve, reject) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: "https://www.googleapis.com/auth/drive.file",
        callback(result) {
          if (!result.access_token) {
            reject(new Error("Google belum memberikan izin unggah."));
            return;
          }
          token = result.access_token;
          expiry = Date.now() + Math.max(0, Number(result.expires_in) - 60) * 1000;
          resolve(token);
        },
        error_callback() { reject(new Error("Jendela izin Google gagal dibuka atau ditutup.")); },
      });
      client.requestAccessToken({ prompt: "" });
    });
  }

  function sessionKey(root, request, file) {
    return JSON.stringify([root.id, request.id, file.name, file.size, file.lastModified]);
  }

  async function api(url, accessToken, options = {}) {
    const response = await fetch(url, {
      ...options,
      headers: { Authorization: `Bearer ${accessToken}`, ...options.headers },
    });
    if (response.status === 401) token = null;
    return response;
  }

  function successful(response) {
    if (response.ok) return response;
    if (response.status === 401) throw new Error("Sesi Google habis. Klik Unggah lagi untuk menyambung.");
    if (response.status === 403) throw new Error("Drive menolak akses. Periksa izin dan ruang penyimpanan akun Google.");
    throw new Error(`Drive gagal memproses unggahan (HTTP ${response.status}). Klik Unggah lagi.`);
  }

  const folderType = "application/vnd.google-apps.folder";

  function rootHeaders(root) {
    return root.key ? { "X-Goog-Drive-Resource-Keys": `${root.id}/${root.key}` } : {};
  }

  async function rootFolder(root, accessToken) {
    const query = "supportsAllDrives=true&fields=id,name,driveId,mimeType,trashed,capabilities(canAddChildren)";
    const response = await api(`https://www.googleapis.com/drive/v3/files/${root.id}?${query}`, accessToken, {
      headers: rootHeaders(root),
    });
    if ([403, 404].includes(response.status)) return null;
    const folder = await successful(response).json();
    if (folder.mimeType !== folderType || folder.trashed || !folder.capabilities?.canAddChildren) {
      throw new Error("Pilih folder aktif yang dapat diisi oleh akun Google ini.");
    }
    return folder;
  }

  function pickFolder(root, accessToken) {
    if (!apiKey || !/^\d+$/.test(projectNumber ?? "")) {
      throw new Error("Tambahkan API key Picker dan nomor proyek Google Cloud untuk memberi izin folder.");
    }
    if (!pickerReady) {
      throw new Error(pickerFailed ? "Pemilih folder Google gagal dimuat. Muat ulang aplikasi." :
        "Pemilih folder Google sedang dimuat. Klik Hubungkan folder lagi.");
    }
    return new Promise((resolve, reject) => {
      const picker = google.picker;
      const folders = new picker.DocsView(picker.ViewId.FOLDERS)
        .setIncludeFolders(true).setSelectFolderEnabled(true);
      const shared = new picker.DocsView(picker.ViewId.FOLDERS)
        .setIncludeFolders(true).setSelectFolderEnabled(true).setEnableDrives(true);
      new picker.PickerBuilder().addView(folders).addView(shared)
        .setTitle("Pilih folder induk yang sama dengan tautan")
        .setDeveloperKey(apiKey).setAppId(projectNumber).setOAuthToken(accessToken).setOrigin(location.origin)
        .setCallback(result => {
          if (result.action === picker.Action.CANCEL) reject(new Error("Pemilihan folder dibatalkan."));
          if (result.action === picker.Action.PICKED) {
            const selected = result.docs?.[0];
            if (selected?.id === root.id) resolve();
            else reject(new Error("Folder terpilih berbeda dari tautan yang dimasukkan."));
          }
        }).build().setVisible(true);
    });
  }

  async function connect(root) {
    const accessToken = await authorize();
    let folder = await rootFolder(root, accessToken);
    if (!folder) {
      await pickFolder(root, accessToken);
      folder = await rootFolder(root, accessToken);
    }
    if (!folder) throw new Error("Akun Google ini belum diberi akses ke folder induk.");
    return { name: folder.name };
  }

  async function findFolder(root, parent, request, accessToken) {
    const search = new URLSearchParams({
      q: `'${parent.id}' in parents and trashed = false and mimeType = '${folderType}' and appProperties has { key='pengajuanId' and value='${request.id}' }`,
      fields: "files(id)",
      pageSize: "1",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });
    if (parent.driveId) {
      search.set("corpora", "drive");
      search.set("driveId", parent.driveId);
    }
    const list = successful(await api(`https://www.googleapis.com/drive/v3/files?${search}`, accessToken, {
      headers: rootHeaders(root),
    }));
    const existing = (await list.json()).files[0];
    if (existing) return existing.id;
    const result = successful(await api("https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id", accessToken, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...rootHeaders(root) },
      body: JSON.stringify({
        name: `Nota ${request.code}`, mimeType: folderType, parents: [parent.id],
        appProperties: { pengajuanId: request.id },
      }),
    }));
    return (await result.json()).id;
  }

  async function createSession(file, folder, accessToken) {
    const endpoint = "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,parents";
    const response = successful(await api(endpoint, accessToken, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Upload-Content-Type": file.type,
        "X-Upload-Content-Length": String(file.size),
      },
      body: JSON.stringify({ name: file.name, parents: [folder] }),
    }));
    const location = response.headers.get("Location");
    if (!location || new URL(location).origin !== "https://www.googleapis.com") {
      throw new Error("Drive gagal membuka sesi unggah. Coba simpan nota lagi.");
    }
    return { folder, location, offset: 0, result: null };
  }

  function received(response) {
    const m = /^bytes=0-(\d+)$/.exec(response.headers.get("Range") ?? "");
    return m ? Number(m[1]) + 1 : 0;
  }

  async function complete(response) {
    const result = await response.json();
    if (!result.id) throw new Error("Drive belum mengembalikan ID nota.");
    return result;
  }

  function put(session, accessToken, contentRange, body) {
    return api(session.location, accessToken, {
      method: "PUT", headers: { "Content-Range": contentRange }, body,
    });
  }

  async function upload(root, request, file, onProgress, resolveFolder) {
    if (!accepted.includes(file.type) || !file.size) throw new Error("Gunakan file PDF, JPG, atau PNG yang berisi data.");
    if (file.size > limit) throw new Error("Batas aplikasi 100 MiB per nota. Kompres file sebelum diunggah.");
    if (!/^[a-f0-9-]{36}$/i.test(request.id)) throw new Error("ID pengajuan tidak valid.");
    if (!root) throw new Error("Hubungkan folder induk di pengaturan Google Drive.");
    const key = sessionKey(root, request, file);
    const accessToken = await authorize();
    let session = sessions.get(key);
    if (session?.result) return session.result;
    const parent = await rootFolder(root, accessToken);
    if (!parent) throw new Error("Hubungkan Google Drive dan pilih folder induk yang sudah ditetapkan.");
    const find = () => findFolder(root, parent, request, accessToken);
    const folder = resolveFolder ? await resolveFolder(find) : await find();

    if (session?.folder === folder) {
      const status = await put(session, accessToken, `bytes */${file.size}`, new Blob());
      if (status.status === 308) session.offset = received(status);
      else if (status.ok) return session.result = await complete(status);
      else if (status.status === 404 || status.status === 410) session = null;
      else successful(status);
    } else {
      session = null;
    }
    if (!session) {
      session = await createSession(file, folder, accessToken);
      sessions.set(key, session);
    }

    onProgress(session.offset / file.size);
    while (session.offset < file.size) {
      const start = session.offset;
      const end = Math.min(start + chunkSize, file.size);
      let response;
      try {
        response = await put(session, accessToken, `bytes ${start}-${end - 1}/${file.size}`, file.slice(start, end, file.type));
      } catch {
        throw new Error("Koneksi terputus. Klik Unggah lagi untuk melanjutkan file yang sama.");
      }
      if (response.status !== 308) {
        session.result = await complete(successful(response));
        onProgress(1);
        return session.result;
      }
      const offset = received(response);
      if (offset <= start || offset > end) throw new Error("Kemajuan unggah belum terkonfirmasi. Klik Unggah lagi.");
      session.offset = offset;
      onProgress(offset / file.size);
    }
    throw new Error("Drive belum mengonfirmasi file. Klik Unggah lagi untuk memeriksa.");
  }

  return { configured, connect, upload, clearUpload: (root, request, file) => sessions.delete(sessionKey(root, request, file)) };
};
