/* ── Auth guard — requires a logged-in session ── */
let _profileUser = null;

async function start() {
    _profileUser = await Auth.requireAuth();
    if (!_profileUser) return; // requireAuth() redirects if no session

    /* Staff accounts (admin/pharmacist/counter) should never browse as a
       customer — same gap fixed on homepage.html, catalog.html and
       medicine.html. */
    if (Auth.isStaff(_profileUser.role)) {
        window.location.replace('admin.html');
        return;
    }

    // No session timeout at all before this — a signed-in customer stayed
    // logged in indefinitely. Auto-logs out after 15 minutes idle.
    Auth.startIdleTimeout();

    populateNav(_profileUser);
    populateForm(_profileUser);
    loadOrderHistory();
    loadPrescriptionHistory();
}

start();

document.getElementById('year').textContent = new Date().getFullYear();

const logoImg = document.getElementById('logo-img');
if (logoImg) {
    logoImg.onload = () => { logoImg.style.display = ''; const fb = document.getElementById('logo-fallback'); if (fb) fb.style.display = 'none'; };
    logoImg.onerror = () => { logoImg.style.display = 'none'; };
}

function esc(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

/* ── Nav: avatar + name ── */
function populateNav(user) {
    const firstName = (user.full_name || user.email || '').trim();
    const initial = firstName.charAt(0).toUpperCase() || '?';
    const avatar = document.getElementById('user-avatar');
    const nameEl = document.getElementById('user-name');
    if (avatar) { avatar.textContent = initial; avatar.title = user.full_name || user.email || ''; }
    if (nameEl) { nameEl.textContent = 'Hi, ' + firstName + '!'; nameEl.style.display = ''; }
}

/* ── Fill the account-details form with the current profile ── */
function populateForm(user) {
    document.getElementById('profile-name').value = user.full_name || '';
    document.getElementById('profile-phone').value = user.phone || '';
    document.getElementById('profile-email').textContent = user.email || '';
}

/* ── Alert helper (shared by both forms) ── */
function showAlert(id, message, type) {
    const el = document.getElementById(id);
    el.textContent = message;
    el.className = 'profile-alert show ' + type;
}
function hideAlert(id) {
    const el = document.getElementById(id);
    el.className = 'profile-alert';
}

/* ── Save account details (PATCH /auth/me) ── */
document.getElementById('save-profile-btn').addEventListener('click', async () => {
    hideAlert('account-alert');
    const full_name = document.getElementById('profile-name').value.trim();
    const phone = document.getElementById('profile-phone').value.trim();

    if (full_name.length < 2) {
        showAlert('account-alert', 'Full name must be at least 2 characters.', 'error');
        return;
    }
    if (phone && (phone.length < 7 || phone.length > 30)) {
        showAlert('account-alert', 'Phone number must be 7 to 30 characters.', 'error');
        return;
    }

    const btn = document.getElementById('save-profile-btn');
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
        const res = await Auth.fetch('/auth/me', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ full_name, phone }),
        });
        const data = await Auth.readJson(res);
        if (!res.ok) throw new Error(data.error || 'Could not update your profile.');

        /* Refresh the cached session + nav greeting so the new name shows
           immediately, without needing a full reload. */
        _profileUser = await Auth.requireAuth();
        populateNav(_profileUser);
        showAlert('account-alert', 'Profile updated successfully.', 'success');
    } catch (err) {
        showAlert('account-alert', err.message, 'error');
    } finally {
        btn.disabled = false; btn.textContent = 'Save Changes';
    }
});

/* ── Change password (POST /auth/password) ── */
document.getElementById('save-password-btn').addEventListener('click', async () => {
    hideAlert('password-alert');
    const current_password = document.getElementById('current-pass').value;
    const new_password = document.getElementById('new-pass').value;
    const confirm_password = document.getElementById('confirm-pass').value;

    if (!current_password || !new_password) {
        showAlert('password-alert', 'Enter your current password and a new password.', 'error');
        return;
    }
    if (new_password.length < 6) {
        showAlert('password-alert', 'New password must be at least 6 characters.', 'error');
        return;
    }
    if (new_password !== confirm_password) {
        showAlert('password-alert', 'New passwords do not match.', 'error');
        return;
    }
    if (new_password === current_password) {
        showAlert('password-alert', 'New password must be different from your current password.', 'error');
        return;
    }

    const btn = document.getElementById('save-password-btn');
    btn.disabled = true; btn.textContent = 'Updating…';
    try {
        const res = await Auth.fetch('/auth/password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ current_password, new_password }),
        });
        const data = await Auth.readJson(res);
        if (!res.ok) throw new Error(data.error || 'Could not update your password.');

        document.getElementById('current-pass').value = '';
        document.getElementById('new-pass').value = '';
        document.getElementById('confirm-pass').value = '';
        showAlert('password-alert', 'Password updated successfully.', 'success');
    } catch (err) {
        showAlert('password-alert', err.message, 'error');
    } finally {
        btn.disabled = false; btn.textContent = 'Update Password';
    }
});

/* ── Show/Hide password toggles ── */
document.querySelectorAll('.pass-toggle-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
        const input = document.getElementById(btn.dataset.target);
        if (!input) return;
        const isHidden = input.type === 'password';
        input.type = isHidden ? 'text' : 'password';
        btn.textContent = isHidden ? 'Hide' : 'Show';
    });
});

/* ── ORDER HISTORY ──
   Full history + progress for the signed-in customer's own orders.
   The homepage only ever showed the 5 most recent as a small widget;
   this account page is the complete, dedicated view. */
const ORDER_STATUS_COLORS = {
    pending: 'var(--muted)',
    confirmed: '#1565C0',
    ready: '#2e7d32',
    completed: '#4caf50',
    cancelled: 'var(--red)',
};
const ORDER_STATUS_LABELS = {
    pending: 'Pending', confirmed: 'Confirmed', ready: 'Ready for pick-up',
    completed: 'Completed', cancelled: 'Cancelled',
};

async function loadOrderHistory() {
    const list = document.getElementById('orders-history-list');
    const countEl = document.getElementById('orders-count');
    try {
        const res = await Auth.fetch('/orders');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Unable to load orders.');

        countEl.textContent = data.length ? `${data.length} order${data.length !== 1 ? 's' : ''}` : '';
        if (!data.length) {
            list.innerHTML = '<div class="small muted">No orders yet. Browse the <a href="catalog.html" style="color:var(--red);">catalog</a> to place your first order.</div>';
            return;
        }

        list.innerHTML = data.map((order) => {
            const label = order.order_label || 'Order #' + String(order.order_id).slice(0, 8).toUpperCase();
            const items = (order.OrderItem || []).map(i => `${esc(i.medicines?.name || 'Item')} × ${i.quantity}`).join(', ');
            const paidNote = order.is_refunded ? ' · Refunded' : order.is_paid ? ' · Paid' : '';
            return `
      <div style="padding:12px 0;border-bottom:1px solid var(--border);">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
          <div>
            <div style="font-weight:700;font-size:13.5px;">${esc(label)}</div>
            <div class="small muted" style="margin-top:2px;">${new Date(order.placed_at).toLocaleString('en-PH')}</div>
          </div>
          <span style="font-size:11.5px;font-weight:700;color:${ORDER_STATUS_COLORS[order.status] || 'var(--muted)'};white-space:nowrap;">
            ${esc(ORDER_STATUS_LABELS[order.status] || order.status)}
          </span>
        </div>
        <div class="small muted" style="margin-top:6px;">${esc(items)}</div>
        <div style="margin-top:6px;font-weight:700;color:var(--red);font-size:13px;">₱${parseFloat(order.total_amount).toFixed(2)}${paidNote}</div>
      </div>
    `;
        }).join('');
    } catch (err) {
        list.innerHTML = `<div class="small muted">${esc(err.message || 'Could not load orders.')}</div>`;
    }
}

/* ── PRESCRIPTION HISTORY ──
   Shows every prescription the customer has submitted and its outcome
   (pending review / approved / rejected with reason). "View" opens the
   same image + rotate/zoom + OCR popup built for the admin queue (#18),
   now available to the customer for their own file. */
const RX_STATUS_LABELS = { pending: 'Pending review', verified: 'Approved', declined: 'Rejected' };
const RX_STATUS_COLORS = { pending: 'var(--muted)', verified: '#2e7d32', declined: 'var(--red)' };

async function loadPrescriptionHistory() {
    const list = document.getElementById('prescriptions-history-list');
    const countEl = document.getElementById('prescriptions-count');
    try {
        const res = await Auth.fetch('/prescriptions');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Unable to load prescriptions.');

        countEl.textContent = data.length ? `${data.length} submitted` : '';
        if (!data.length) {
            list.innerHTML = '<div class="small muted">No prescriptions submitted yet.</div>';
            return;
        }

        list.innerHTML = data.map((rx) => {
            const label = RX_STATUS_LABELS[rx.status] || rx.status;
            const color = RX_STATUS_COLORS[rx.status] || 'var(--muted)';
            const reason = rx.status === 'declined' && rx.rejection_reason
                ? `<div class="small" style="color:var(--red);margin-top:4px;">Reason: ${esc(rx.rejection_reason)}</div>` : '';
            return `
      <div style="padding:12px 0;border-bottom:1px solid var(--border);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
          <div>
            <div style="font-weight:700;font-size:13.5px;">Prescription #${esc(String(rx.prescription_id).slice(0, 8).toUpperCase())}</div>
            <div class="small muted" style="margin-top:2px;">${new Date(rx.uploaded_at).toLocaleString('en-PH')}</div>
          </div>
          <div style="display:flex;align-items:center;gap:10px;">
            <span style="font-size:11.5px;font-weight:700;color:${color};white-space:nowrap;">${esc(label)}</span>
            <button class="btn-ghost" style="font-size:12px;padding:6px 12px;" onclick="viewMyPrescription('${rx.prescription_id}')">View</button>
          </div>
        </div>
        ${reason}
      </div>
    `;
        }).join('');
    } catch (err) {
        list.innerHTML = `<div class="small muted">${esc(err.message || 'Could not load prescriptions.')}</div>`;
    }
}

/* ── PRESCRIPTION VIEWER (customer's own file) ──
   Same image + rotate/zoom + OCR pattern as the admin prescription
   viewer (#18), scoped to the customer's own prescription — the backend
   now allows an owner to fetch their own file (see #4/#18 backend change). */
const TESSERACT_SRC = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
let _tesseractLoading = null;
const _rxOcrCache = {};
const _rxViewState = { rotation: 0, zoom: 1 };

function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (!_tesseractLoading) {
        _tesseractLoading = new Promise((resolve, reject) => {
            const tag = document.createElement('script');
            tag.src = TESSERACT_SRC;
            tag.async = true;
            tag.onload = () => resolve(window.Tesseract);
            tag.onerror = () => { _tesseractLoading = null; reject(new Error('Could not load the OCR reader. Check your internet connection.')); };
            document.head.appendChild(tag);
        });
    }
    return _tesseractLoading;
}

function closeRxView() { document.getElementById('rx-view-overlay').classList.remove('open'); }

function rxViewApplyTransform() {
    const img = document.getElementById('rx-view-img');
    if (!img) return;
    img.style.transform = `rotate(${_rxViewState.rotation}deg) scale(${_rxViewState.zoom})`;
}
function rxViewRotate(deg) { _rxViewState.rotation = (_rxViewState.rotation + deg + 360) % 360; rxViewApplyTransform(); }
function rxViewZoom(delta) { _rxViewState.zoom = Math.min(3, Math.max(0.5, Math.round((_rxViewState.zoom + delta) * 10) / 10)); rxViewApplyTransform(); }
function rxViewReset() { _rxViewState.rotation = 0; _rxViewState.zoom = 1; rxViewApplyTransform(); }

function renderRxOcrSection(result) {
    const text = result.text.trim()
        ? `<pre style="white-space:pre-wrap;word-break:break-word;max-height:200px;overflow-y:auto;background:var(--off-white);border:1px solid var(--border);border-radius:12px;padding:12px;font-size:12.5px;line-height:1.5;margin:0;">${esc(result.text.trim())}</pre>`
        : '<p class="small muted">No readable text was found.</p>';
    return `<div class="small" style="font-weight:700;margin:12px 0 6px;">Text read from your prescription</div>${text}
    <p class="small muted" style="margin-top:10px;">OCR is only a helper — the pharmacist's review is what matters.</p>`;
}

function renderRxViewerShell(imgUrl, isPdf) {
    const imageArea = isPdf
        ? `<p style="margin:0 0 14px;">This is a PDF. <a href="${imgUrl}" target="_blank" rel="noopener">Open it in a new tab</a> to view it — rotate/zoom and text reading work on photos only.</p>`
        : `
      <div style="display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap;">
        <button class="btn-ghost" type="button" style="font-size:12px;padding:6px 12px;" onclick="rxViewRotate(-90)">⟲ Rotate</button>
        <button class="btn-ghost" type="button" style="font-size:12px;padding:6px 12px;" onclick="rxViewRotate(90)">⟳ Rotate</button>
        <button class="btn-ghost" type="button" style="font-size:12px;padding:6px 12px;" onclick="rxViewZoom(0.2)">+ Zoom</button>
        <button class="btn-ghost" type="button" style="font-size:12px;padding:6px 12px;" onclick="rxViewZoom(-0.2)">− Zoom</button>
        <button class="btn-ghost" type="button" style="font-size:12px;padding:6px 12px;" onclick="rxViewReset()">Reset</button>
      </div>
      <div style="overflow:auto;max-height:46vh;border:1px solid var(--border);border-radius:12px;background:var(--off-white);display:flex;align-items:center;justify-content:center;margin-bottom:14px;">
        <img id="rx-view-img" src="${imgUrl}" alt="Prescription" style="max-width:100%;transition:transform 0.15s;transform-origin:center center;" />
      </div>`;
    return `${imageArea}<div id="rx-view-ocr"><p class="small muted">Reading text from the prescription…</p></div>`;
}

async function viewMyPrescription(id) {
    _rxViewState.rotation = 0; _rxViewState.zoom = 1;
    try {
        const res = await Auth.fetch(`/prescriptions/${id}/file`);
        const data = await Auth.readJson(res);
        if (!res.ok || data.__notJson) throw new Error(data.error || 'Could not load the file.');

        document.getElementById('rx-view-overlay').classList.add('open');
        const isPdf = /\.pdf(\?|$)/i.test(data.url || '');
        document.getElementById('rx-view-body').innerHTML = renderRxViewerShell(data.url, isPdf);
        if (isPdf) return;

        if (_rxOcrCache[id]) {
            document.getElementById('rx-view-ocr').innerHTML = renderRxOcrSection(_rxOcrCache[id]);
            return;
        }
        const fileRes = await fetch(data.url);
        if (!fileRes.ok) throw new Error('Could not download the file.');
        const blob = await fileRes.blob();
        if (blob.type === 'application/pdf') {
            document.getElementById('rx-view-ocr').innerHTML = '<p class="small muted">This file is a PDF — use the link above to view it.</p>';
            return;
        }
        const Tesseract = await loadTesseract();
        const { data: ocr } = await Tesseract.recognize(blob, 'eng', {
            logger: (m) => {
                if (m.status === 'recognizing text') {
                    const el = document.getElementById('rx-view-ocr');
                    if (el) el.innerHTML = `<p class="small muted">Reading text… ${Math.round(m.progress * 100)}%</p>`;
                }
            },
        });
        const text = ocr?.text || '';
        _rxOcrCache[id] = { text };
        const el = document.getElementById('rx-view-ocr');
        if (el) el.innerHTML = renderRxOcrSection(_rxOcrCache[id]);
    } catch (err) {
        showToast(err.message || 'Could not open the prescription.', 5000);
    }
}
