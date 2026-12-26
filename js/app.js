(function () {
  const GAS_URL = (window.KP_CONFIG && window.KP_CONFIG.GAS_URL) || '';
  const STATE = {
    token: sessionStorage.getItem('kp_token') || '',
    user: null,
    inflight: new Map(),
    cache: new Map()
  };

  function toast(msg, type) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.className = 'toast show ' + (type || '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.className = 'toast'; }, 3500);
  }

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function clearSession() {
    STATE.token = '';
    STATE.user = null;
    sessionStorage.removeItem('kp_token');
    toggleAdminBoxes(false);
  }

  async function apiGet(params) {
    if (!GAS_URL) throw new Error('GAS_URL belum dikonfigurasi.');
    const qs = new URLSearchParams(params).toString();
    const key = 'GET:' + qs;
    if (STATE.inflight.has(key)) return STATE.inflight.get(key);
    const p = fetch(GAS_URL + '?' + qs, { redirect: 'follow' })
      .then(r => r.json())
      .finally(() => STATE.inflight.delete(key));
    STATE.inflight.set(key, p);
    const res = await p;
    if (!res.success) {
      if (/sesi/i.test(res.message || '')) clearSession();
      throw new Error(res.message || 'Gagal memuat data.');
    }
    return res.data;
  }

  async function apiPost(action, data, withToken) {
    if (!GAS_URL) throw new Error('GAS_URL belum dikonfigurasi.');
    const body = { action, data: data || {} };
    if (withToken) body.token = STATE.token;
    const res = await fetch(GAS_URL, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    });
    const json = await res.json();
    if (!json.success) {
      if (/sesi/i.test(json.message || '')) clearSession();
      throw new Error(json.message || 'Permintaan gagal.');
    }
    return json.data;
  }

  function switchView(viewId) {
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === viewId));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === viewId));
    if (viewId === 'view-rombongan') loadQuota();
    if (viewId === 'view-admin' && STATE.token) loadAdminDashboard();
  }

  function toggleAdminBoxes(loggedIn) {
    document.getElementById('admin-login-box').style.display = loggedIn ? 'none' : 'block';
    document.getElementById('admin-panel-box').style.display = loggedIn ? 'block' : 'none';
  }

  function startClock() {
    const el = document.getElementById('tamu-clock');
    const tick = () => { el.textContent = new Date().toLocaleString('id-ID', { dateStyle: 'full', timeStyle: 'short' }); };
    tick();
    setInterval(tick, 30000);
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const parts = String(reader.result).split(',');
        resolve({ name: file.name, mimeType: file.type || 'application/pdf', base64: parts[1] || '' });
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function loadQuota() {
    const tgl = document.getElementById('romb-tanggal').value;
    if (!tgl) return;
    try {
      const q = await apiGet({ action: 'quota', tanggal: tgl });
      const pct = q.maksimal > 0 ? Math.min(100, Math.round((q.terpakai / q.maksimal) * 100)) : 0;
      document.getElementById('quota-summary').textContent = q.sisa + ' peserta sisa kuota';
      document.getElementById('quota-bar').style.width = pct + '%';
      document.getElementById('quota-detail').textContent = q.terpakai + ' / ' + q.maksimal + ' terpakai (tervalidasi LockService)';
      const badge = document.getElementById('quota-badge');
      if (q.sisa > 0) {
        badge.textContent = 'Tersedia';
        badge.className = 'badge badge-ok';
      } else {
        badge.textContent = 'Penuh';
        badge.className = 'badge badge-err';
      }
      document.getElementById('tamu-antrean').textContent = q.terpakai;
    } catch (err) {
      toast(err.message, 'err');
    }
  }

  async function loadAdminDashboard() {
    try {
      const d = await apiGet({ action: 'adminDashboard', token: STATE.token });
      toggleAdminBoxes(true);
      document.getElementById('kpi-hari').textContent = d.hari_ini;
      document.getElementById('kpi-bulan').textContent = d.bulan_ini;
      document.getElementById('kpi-romb').textContent = d.rombongan_terjadwal;
      document.getElementById('kpi-sisa').textContent = d.kuota_hari_ini ? d.kuota_hari_ini.sisa : 0;
      if (d.kuota_hari_ini) document.getElementById('input-kuota-harian').value = d.kuota_hari_ini.maksimal;

      const vBox = document.getElementById('admin-verifikasi-list');
      if (!d.rombongan || !d.rombongan.length) {
        vBox.innerHTML = '<p style="color:var(--muted);">Belum ada pengajuan rombongan.</p>';
      } else {
        vBox.innerHTML = d.rombongan.map(r => {
          const cls = r.status_verifikasi === 'Disetujui' ? 'badge-ok' : (r.status_verifikasi === 'Ditolak' ? 'badge-err' : 'badge-warn');
          return `
            <div class="item-card" data-id="${esc(r.id_rombongan)}">
              <div class="card-head">
                <div><strong class="tnum">${esc(r.id_rombongan)}</strong> — ${esc(r.nama_instansi)}</div>
                <span class="badge ${cls}">${esc(r.status_verifikasi)}</span>
              </div>
              <div class="tnum" style="margin-bottom:6px;">PIC: ${esc(r.nama_pic)} (${esc(r.jumlah_peserta)} peserta) • ${esc(r.tanggal_kunjungan)} • ${esc(r.sesi_waktu)}</div>
              ${r.link_surat ? `<div style="margin-bottom:8px;"><a href="${esc(r.link_surat)}" target="_blank" rel="noopener">Lihat Surat di Google Drive</a></div>` : ''}
              <div class="field">
                <input class="catatan-input" placeholder="Catatan pustakawan untuk email GmailApp..." value="${esc(r.catatan_admin)}" />
              </div>
              <div class="row-split">
                <button type="button" class="btn btn-success btn-verify" data-status="Disetujui">Setujui (Antre Gmail)</button>
                <button type="button" class="btn btn-danger btn-verify" data-status="Ditolak">Tolak</button>
              </div>
            </div>`;
        }).join('');
      }

      const tBox = document.getElementById('admin-tamu-list');
      tBox.innerHTML = (d.recent_tamu || []).map(t =>
        `<div class="well tnum"><strong>${esc(t.nama)}</strong> • ${esc(t.kategori)} • ${esc(t.instansi)} (${esc(t.tujuan)})</div>`
      ).join('') || '<p style="color:var(--muted);">Belum ada data buku tamu.</p>';
    } catch (err) {
      toast(err.message, 'err');
    }
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-toggle-password]');
    if (!btn) return;
    const input = document.getElementById(btn.dataset.togglePassword);
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.textContent = show ? 'Sembunyi' : 'Lihat';
    btn.setAttribute('aria-pressed', String(show));
  });

  document.querySelectorAll('.nav-btn').forEach(btn => btn.addEventListener('click', () => switchView(btn.dataset.view)));
  document.getElementById('btn-top-admin').addEventListener('click', () => switchView('view-admin'));

  document.querySelectorAll('#tamu-kategori-group .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#tamu-kategori-group .seg-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('tamu-kategori').value = btn.dataset.val;
    });
  });

  document.getElementById('form-tamu').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btn-submit-tamu');
    btn.disabled = true;
    try {
      const data = await apiPost('bukuTamu', {
        nama_lengkap: document.getElementById('tamu-nama').value,
        kategori_pengunjung: document.getElementById('tamu-kategori').value,
        instansi_asal: document.getElementById('tamu-instansi').value,
        nomor_hp: document.getElementById('tamu-hp').value,
        tujuan_kunjungan: document.querySelector('input[name="tujuan_kunjungan"]:checked').value
      });
      document.getElementById('tamu-antrean').textContent = data.antrean_hari_ini;
      document.getElementById('card-badge-tamu').style.display = 'block';
      document.getElementById('badge-tamu-body').innerHTML =
        `<strong>ID: ${esc(data.id_kunjungan)}</strong><br>${esc(data.nama_lengkap)} • ${esc(data.instansi_asal)}<br>${esc(data.waktu_masuk)} • ${esc(data.tujuan_kunjungan)}`;
      e.target.reset();
      toast('Presensi berhasil dicatat.', 'ok');
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });

  const pesertaInput = document.getElementById('romb-peserta');
  const pesertaLabel = document.getElementById('romb-peserta-label');
  document.getElementById('btn-minus-peserta').addEventListener('click', () => {
    const v = Math.max(1, Number(pesertaInput.value) - 5);
    pesertaInput.value = v; pesertaLabel.textContent = v;
  });
  document.getElementById('btn-plus-peserta').addEventListener('click', () => {
    const v = Number(pesertaInput.value) + 5;
    pesertaInput.value = v; pesertaLabel.textContent = v;
  });
  document.getElementById('romb-tanggal').addEventListener('change', loadQuota);

  document.getElementById('form-rombongan').addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = document.getElementById('romb-surat').files[0];
    if (!file) return toast('Pilih berkas surat permohonan.', 'err');
    if (file.size > (window.KP_CONFIG.MAX_UPLOAD_MB || 5) * 1024 * 1024) return toast('Ukuran berkas maksimal 5 MB.', 'err');
    const btn = document.getElementById('btn-submit-rombongan');
    btn.disabled = true;
    try {
      const fileObj = await fileToBase64(file);
      const res = await apiPost('daftarRombongan', {
        nama_instansi: document.getElementById('romb-instansi').value,
        nama_pic: document.getElementById('romb-pic').value,
        kontak_pic: document.getElementById('romb-hp').value,
        email_pic: document.getElementById('romb-email').value,
        tanggal_kunjungan: document.getElementById('romb-tanggal').value,
        sesi_waktu: document.getElementById('romb-sesi').value,
        jumlah_peserta: Number(pesertaInput.value),
        file_surat: fileObj
      });
      const box = document.getElementById('card-booking-result');
      box.style.display = 'block';
      box.innerHTML = `<h3 class="card-title tnum">Kode Booking: ${esc(res.id_rombongan)}</h3><p>Status: <span class="badge badge-warn">${esc(res.status_verifikasi)}</span></p><p><a href="${esc(res.link_surat)}" target="_blank" rel="noopener">Lihat Surat di Google Drive</a></p>`;
      e.target.reset();
      loadQuota();
      toast('Permohonan rombongan terkirim.', 'ok');
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('form-cek-status').addEventListener('submit', async (e) => {
    e.preventDefault();
    const kode = document.getElementById('input-kode-booking').value.trim();
    try {
      const d = await apiGet({ action: 'status', kode });
      const cls = d.status_verifikasi === 'Disetujui' ? 'badge-ok' : (d.status_verifikasi === 'Ditolak' ? 'badge-err' : 'badge-warn');
      const box = document.getElementById('card-status-result');
      box.style.display = 'block';
      box.innerHTML = `
        <div class="card-head"><h3 class="card-title tnum">${esc(d.id_rombongan)}</h3><span class="badge ${cls}">${esc(d.status_verifikasi)}</span></div>
        <p><strong>Instansi:</strong> ${esc(d.nama_instansi)}<br><strong>PIC:</strong> ${esc(d.nama_pic)}<br><strong>Jadwal:</strong> ${esc(d.tanggal_kunjungan)} • ${esc(d.sesi_waktu)}<br><strong>Peserta:</strong> ${esc(d.jumlah_peserta)} orang</p>
        <div class="well"><strong>Catatan Pustakawan:</strong><br>${esc(d.catatan_admin || '-')}</div>
        ${d.link_surat ? `<a class="btn btn-outline" href="${esc(d.link_surat)}" target="_blank" rel="noopener">Lihat Salinan Surat di Drive</a>` : ''}`;
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  document.getElementById('form-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiPost('login', {
        username: document.getElementById('login-username').value,
        password: document.getElementById('login-password').value
      });
      const token = res.token || (res.data && res.data.token) || '';
      const user = res.user || (res.data && res.data.user) || { nama: 'Pustakawan' };
      if (!token) throw new Error('Token sesi tidak diterima dari server.');
      STATE.token = token;
      STATE.user = user;
      sessionStorage.setItem('kp_token', token);
      document.getElementById('login-password').type = 'password';
      document.getElementById('admin-nama').textContent = user.nama;
      toast('Login berhasil.', 'ok');
      loadAdminDashboard();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  document.getElementById('btn-logout').addEventListener('click', () => {
    clearSession();
    toast('Anda telah keluar.', 'ok');
  });

  document.getElementById('btn-simpan-kuota').addEventListener('click', async () => {
    try {
      await apiPost('updateKuota', { maksimal_peserta_harian: Number(document.getElementById('input-kuota-harian').value) }, true);
      toast('Kuota harian diperbarui.', 'ok');
      loadAdminDashboard();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  document.getElementById('btn-flush-notif').addEventListener('click', async () => {
    try {
      const r = await apiPost('prosesAntrian', {}, true);
      toast('Antrean Gmail diproses: ' + (r.processed || 0) + ' terkirim.', 'ok');
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  document.getElementById('admin-verifikasi-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('.btn-verify');
    if (!btn) return;
    const card = btn.closest('.item-card');
    const idRombongan = card.dataset.id;
    const catatan = card.querySelector('.catatan-input').value;
    try {
      await apiPost('verifikasiRombongan', { id_rombongan: idRombongan, status_verifikasi: btn.dataset.status, catatan_admin: catatan }, true);
      toast('Status ' + idRombongan + ' diperbarui & email diantrekan.', 'ok');
      loadAdminDashboard();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  // Inisialisasi awal
  const today = new Date().toISOString().slice(0, 10);
  document.getElementById('romb-tanggal').value = today;
  startClock();
  loadQuota();
  if (STATE.token) toggleAdminBoxes(true);
})();