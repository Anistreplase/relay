// =========================================
// RELAY PROTOTYPE - SHARED LOGIC (app.js)
// =========================================
// Every page loads this file. The HTML pages call the helper functions
// defined here, so if one of them is missing the matching feature quietly
// stops working. Sections:
//   1. Storage + data helpers (households, scope, users)
//   2. Audit log
//   3. Modals (generic, notice, export confirm)
//   4. CSV export
//   5. Delete + verification
//   6. Sign-in, roles, notifications
//   7. Offline / network banner
//   8. Page startup
// =========================================

// -----------------------------------------
// 1. STORAGE + DATA HELPERS
// -----------------------------------------
function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null || raw === undefined || raw === '') return fallback;
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch (e) {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.error('Could not save ' + key, e);
    return false;
  }
}

function escapeAppHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getCurrentRole() {
  return localStorage.getItem('relay-role') || 'Barangay Official';
}

function getCurrentWorkspace() {
  return localStorage.getItem('relay-workspace') || 'Barangay San Miguel';
}

// "Barangay Tibanga" -> "Tibanga". City-wide admins have no single barangay.
function getActiveBarangayName() {
  const workspace = getCurrentWorkspace();
  if (workspace === 'City-Wide Administration') return 'San Miguel';
  return workspace.replace(/^Barangay\s+/i, '').trim() || 'San Miguel';
}

function isCityWideView() {
  return getCurrentRole() === 'Admin' && getCurrentWorkspace() === 'City-Wide Administration';
}

// Every household that currently exists: sample data (minus deleted ones)
// plus anything added or edited in the browser. A saved copy wins over the
// sample copy with the same ID, so an edited sample household is not listed twice.
function getAllActiveHouseholds(staticHouseholds) {
  const base = staticHouseholds || (typeof households !== 'undefined' ? households : {});
  const deletedStatic = readJSON('deleted_static_households', []);
  const custom = readJSON('custom_households', {});
  const merged = {};

  Object.keys(base).forEach(id => {
    if (!deletedStatic.includes(id)) merged[id] = base[id];
  });
  Object.keys(custom).forEach(id => {
    merged[id] = custom[id];
  });

  return Object.values(merged);
}

// Same as above, limited to what the signed-in person is allowed to see.
function getScopedHouseholds(staticHouseholds) {
  const all = getAllActiveHouseholds(staticHouseholds);
  if (isCityWideView()) return all;
  const barangay = getActiveBarangayName();
  return all.filter(hh => String(hh.barangay || '').toLowerCase() === barangay.toLowerCase());
}

function canDeleteHouseholdRecord(hh) {
  const role = getCurrentRole();
  if (role === 'Admin' || role === 'Barangay Official') return true;
  // Purok officers can only remove records nobody has verified yet.
  const status = hh && hh.id ? (localStorage.getItem('record_' + hh.id) || 'Unverified') : 'Unverified';
  return status !== 'Verified';
}

// -----------------------------------------
// DUPLICATE RULE
// -----------------------------------------
// A household is a duplicate ONLY when BOTH are true:
//   1. the household head name is the same, and
//   2. the list of member names is exactly the same (order, capitals and
//      extra spaces do not matter).
// Same surname with different family members is NOT a duplicate.
// Address and purok are ignored on purpose.
function normalizeNameKey(value) {
  return String(value ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')  // strip accents (Niño -> Nino)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')                       // drop punctuation
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizedMemberKeys(memberNames) {
  return (memberNames || [])
    .map(normalizeNameKey)
    .filter(Boolean)
    .sort();
}

// Groups a list of households into sets of duplicates (same head + same member names).
// Returns an array of arrays, e.g. [[hhA, hhB], [hhC, hhD, hhE]].
function findDuplicateGroups(list) {
  const buckets = {};
  (list || []).forEach(hh => {
    const headKey = normalizeNameKey(hh && hh.head);
    const members = normalizedMemberKeys(
      Array.isArray(hh && hh.members) ? hh.members.map(m => m && m.name) : []
    );
    if (!headKey || members.length === 0) return;
    const key = headKey + '|' + members.join('|');
    (buckets[key] = buckets[key] || []).push(hh);
  });
  return Object.values(buckets).filter(group => group.length > 1);
}

// { "HH-SM-0205": ["HH-SM-5909"], "HH-SM-5909": ["HH-SM-0205"] }
function getDuplicateMap(list) {
  const map = {};
  findDuplicateGroups(list).forEach(group => {
    group.forEach(hh => {
      map[hh.id] = group.filter(o => o.id !== hh.id).map(o => o.id);
    });
  });
  return map;
}

function findExactDuplicateHouseholds(head, memberNames, excludeId) {
  const headKey = normalizeNameKey(head);
  const wanted = normalizedMemberKeys(memberNames);
  if (!headKey || wanted.length === 0) return []; // nothing to compare yet

  const pool = typeof households !== 'undefined' ? getScopedHouseholds(households) : [];
  return pool.filter(other => {
    if (!other || (excludeId && other.id === excludeId)) return false;
    if (normalizeNameKey(other.head) !== headKey) return false;

    const otherMembers = normalizedMemberKeys(
      Array.isArray(other.members) ? other.members.map(m => m && m.name) : []
    );
    return otherMembers.length === wanted.length &&
           otherMembers.every((name, i) => name === wanted[i]);
  });
}

function inferWorkspaceFromEmail(email) {
  const e = String(email || '').toLowerCase();
  if (e.includes('tibanga')) return 'Barangay Tibanga';
  if (e.includes('saray')) return 'Barangay Saray';
  if (e.includes('sanmiguel') || e.includes('san miguel')) return 'Barangay San Miguel';
  return null; // unknown: caller keeps whatever workspace is already saved
}

// User accounts shown on the Manage users page.
function getRelayUsers() {
  let list = readJSON('relay_users', null);
  if (!Array.isArray(list)) {
    const defaults = typeof DEFAULT_RELAY_USERS !== 'undefined' ? DEFAULT_RELAY_USERS : [];
    list = defaults.map(u => ({ ...u }));
    writeJSON('relay_users', list);
  }
  return list;
}

// -----------------------------------------
// 2. AUDIT LOG
// -----------------------------------------
// Stored as audit_log_<recordId> = [{ action, details, user, timestamp }, ...]
// The dashboard reads every key that starts with "audit_log_".
function addAuditLog(recordId, action, details) {
  try {
    const key = 'audit_log_' + (recordId || 'SYSTEM');
    const logs = readJSON(key, []);
    logs.push({
      action: String(action || 'Change'),
      details: String(details || ''),
      user: localStorage.getItem('relay-user') || 'Unknown user',
      timestamp: new Date().toISOString()
    });
    // Keep the log from growing forever in localStorage.
    writeJSON(key, logs.slice(-200));
  } catch (e) {
    console.error('Audit log failed', e);
  }
}

// -----------------------------------------
// 3. MODALS
// -----------------------------------------
function showModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.style.display = 'flex';
}

function hideModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.style.display = 'none';
}

function ensureModal(id, innerHtml) {
  let modal = document.getElementById(id);
  if (!modal) {
    modal = document.createElement('div');
    modal.id = id;
    modal.className = 'modal-overlay';
    document.body.appendChild(modal);
  }
  modal.innerHTML = innerHtml;
  return modal;
}

function openNoticeModal(title, message, eyebrow) {
  ensureModal('modal-notice', `
    <div class="modal-box" style="max-width: 440px;">
      <div class="modal-eyebrow">${escapeAppHtml(eyebrow || 'Notice')}</div>
      <div class="modal-title">${escapeAppHtml(title || 'Notice')}</div>
      <div class="modal-desc">${escapeAppHtml(message || '')}</div>
      <div class="modal-footer">
        <div class="modal-footer-text"></div>
        <div class="modal-actions">
          <button type="button" class="btn btn-primary" onclick="hideModal('modal-notice')">OK</button>
        </div>
      </div>
    </div>
  `);
  showModal('modal-notice');
}

let _exportConfirmCallback = null;

function openExportConfirmModal(label, onConfirm) {
  if (!navigator.onLine) {
    alert('You are currently offline. This action cannot be completed until you reconnect.');
    return;
  }
  _exportConfirmCallback = typeof onConfirm === 'function' ? onConfirm : null;
  ensureModal('modal-export-confirm', `
    <div class="modal-box" style="max-width: 460px;">
      <div class="modal-eyebrow">Export</div>
      <div class="modal-title">Download ${escapeAppHtml(label || 'report')}?</div>
      <div class="modal-desc">A CSV file for your current workspace will be downloaded to this device. It contains household information, so store it securely.</div>
      <div class="modal-footer">
        <div class="modal-footer-text">This export will be added to the audit log.</div>
        <div class="modal-actions">
          <button type="button" class="btn btn-primary" onclick="confirmExport('${escapeAppHtml(label || 'report').replace(/'/g, '')}')">Download CSV</button>
          <button type="button" class="btn btn-secondary" onclick="hideModal('modal-export-confirm')">Cancel</button>
        </div>
      </div>
    </div>
  `);
  showModal('modal-export-confirm');
}

function confirmExport(label) {
  hideModal('modal-export-confirm');
  const cb = _exportConfirmCallback;
  _exportConfirmCallback = null;
  if (!cb) return;
  try {
    cb();
    addAuditLog('SYSTEM', 'Data Exported', 'Exported ' + label + ' for ' + getCurrentWorkspace() + '.');
  } catch (err) {
    console.error(err);
    openNoticeModal('Export failed', 'Something went wrong while building the file: ' + err.message, 'Export');
  }
}

// -----------------------------------------
// 4. CSV EXPORT
// -----------------------------------------
function csvCell(value) {
  let text = String(value ?? '');
  // Stop spreadsheet apps from running cells that start with = + - @ as formulas.
  if (/^[=+\-@]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

function downloadRelayCsv(filename, rows) {
  const csv = rows.map(row => row.map(csvCell).join(',')).join('\r\n');
  // The leading BOM makes Excel read the file as UTF-8.
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename || 'relay-export.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// -----------------------------------------
// 5. DELETE + VERIFICATION
// -----------------------------------------
function deleteHouseholdRecord(id, onDone) {
  if (!confirm('Are you sure you want to delete this household record? This action cannot be undone.')) return false;

  const custom = readJSON('custom_households', {});
  if (custom[id]) {
    delete custom[id];
    writeJSON('custom_households', custom);
  }
  // Sample households live in database.js, so they are hidden instead of removed.
  if (typeof households !== 'undefined' && households[id]) {
    const deletedStatic = readJSON('deleted_static_households', []);
    if (!deletedStatic.includes(id)) deletedStatic.push(id);
    writeJSON('deleted_static_households', deletedStatic);
  }

  localStorage.removeItem('record_' + id);
  addAuditLog(id, 'Record Deleted', 'Household record removed.');
  if (typeof onDone === 'function') onDone();
  return true;
}

// Called from the "Continue" button on review.html.
function saveVerification() {
  const checked = document.querySelector('input[name="verification"]:checked');
  if (!checked) {
    openNoticeModal('Choose a decision', 'Select Verified, Needs Correction, or Unable to Verify first.', 'Verification');
    return;
  }

  // The ID in the page address is the record being reviewed right now.
  // "selected_household" is only a fallback for older links.
  const params = new URLSearchParams(window.location.search);
  const recordId = params.get('id') || localStorage.getItem('selected_household');
  if (!recordId) {
    openNoticeModal('Record not found', 'Open this page from the household list so Relay knows which record to update.', 'Verification');
    return;
  }

  const selectedStatus = checked.value;
  const previous = localStorage.getItem('record_' + recordId) || 'Unverified';
  localStorage.setItem('record_' + recordId, selectedStatus);
  localStorage.setItem('selected_household', recordId);

  addAuditLog(recordId, 'Verification Decision', 'Status changed from ' + previous + ' to ' + selectedStatus + '.');

  if (!navigator.onLine) {
    const offlineQueue = readJSON('offline_queue', []);
    offlineQueue.push({ id: recordId, type: 'verification', status: selectedStatus, timestamp: Date.now() });
    writeJSON('offline_queue', offlineQueue);
  }

  sessionStorage.removeItem('notifs-read');
  window.location.href = 'records.html';
}

// -----------------------------------------
// 6. SIGN-IN, ROLES, NOTIFICATIONS
// -----------------------------------------
function simulateLogin(event) {
  event.preventDefault();
  const email = document.getElementById('email').value.trim().toLowerCase();
  if (!email) return;

  let assignedRole = 'Barangay Official';
  let assignedWorkspace = 'Barangay San Miguel';

  if (email.includes('admin') || email.includes('citydrrm')) {
    assignedRole = 'Admin';
    assignedWorkspace = 'City-Wide Administration';
  } else if (email.includes('purok')) {
    assignedRole = 'Purok Officer';
  }

  if (assignedRole !== 'Admin') {
    assignedWorkspace = inferWorkspaceFromEmail(email) || 'Barangay San Miguel';
  }

  localStorage.setItem('relay-user', email);
  localStorage.setItem('relay-role', assignedRole);
  localStorage.setItem('relay-workspace', assignedWorkspace);

  addAuditLog('SYSTEM', 'Signed In', email + ' signed in as ' + assignedRole + '.');
  window.location.href = 'dashboard.html';
}

function updateUserProfile() {
  const savedRole = getCurrentRole();
  const savedWorkspace = getCurrentWorkspace();

  const nameEl = document.querySelector('.user-name');
  const roleEl = document.querySelector('.user-role');
  const workspaceSelector = document.getElementById('workspace-selector');
  const navUsers = document.getElementById('nav-users');

  const setNav = (href, visible) => {
    const link = document.querySelector('.sidebar-nav a[href="' + href + '"]');
    if (link) link.style.display = visible ? 'flex' : 'none';
  };

  if (!nameEl || !roleEl) return;

  const lockWorkspace = () => {
    if (!workspaceSelector) return;
    workspaceSelector.innerHTML = '<option>' + escapeAppHtml(savedWorkspace) + '</option>';
    workspaceSelector.disabled = true;
    workspaceSelector.style.cursor = 'not-allowed';
  };

  if (savedRole === 'Admin') {
    nameEl.textContent = 'System Administrator';
    roleEl.textContent = 'Full system access';

    if (workspaceSelector) {
      const options = ['City-Wide Administration', 'Barangay San Miguel', 'Barangay Tibanga', 'Barangay Saray'];
      workspaceSelector.innerHTML = options
        .map(o => '<option' + (o === savedWorkspace ? ' selected' : '') + '>' + o + '</option>')
        .join('');
      workspaceSelector.disabled = false;
      workspaceSelector.style.cursor = 'pointer';
      workspaceSelector.onchange = () => {
        localStorage.setItem('relay-workspace', workspaceSelector.value);
        window.location.reload();
      };
    }

    ['dashboard', 'records', 'verify', 'preparedness', 'evacuation', 'revalidation', 'reports']
      .forEach(p => setNav(p + '.html', true));
    if (navUsers) navUsers.style.display = 'flex';

  } else if (savedRole === 'Purok Officer') {
    nameEl.textContent = 'Purok Officer';
    roleEl.textContent = 'Data collection & updates';
    lockWorkspace();

    ['records', 'revalidation'].forEach(p => setNav(p + '.html', true));
    ['dashboard', 'verify', 'preparedness', 'evacuation', 'reports'].forEach(p => setNav(p + '.html', false));
    if (navUsers) navUsers.style.display = 'none';

  } else {
    nameEl.textContent = 'Barangay Official';
    roleEl.textContent = 'Review & coordination';
    lockWorkspace();

    ['dashboard', 'records', 'verify', 'preparedness', 'evacuation', 'revalidation', 'reports']
      .forEach(p => setNav(p + '.html', true));
    if (navUsers) navUsers.style.display = 'none';
  }
}

function initNotifications() {
  const topbarRight = document.querySelector('.topbar-right');
  if (!topbarRight) return;

  const bellHTML = `
    <div id="notif-container" style="position: relative; cursor: pointer;">
      <span id="notif-bell" style="font-size: 18px; position: relative;">🔔
        <span id="notif-badge" style="display: none; position: absolute; top: -2px; right: -2px; width: 8px; height: 8px; background: #EF4444; border-radius: 50%; border: 2px solid var(--white);"></span>
      </span>
      <div id="notif-dropdown" style="display: none; position: absolute; top: 30px; right: -10px; width: 320px; background: var(--white); border: 1px solid var(--border); border-radius: 8px; box-shadow: 0 10px 25px rgba(0,0,0,0.1); z-index: 1000; padding: 16px;">
        <h4 style="font-size: 14px; font-weight: 600; margin-bottom: 12px; display: flex; justify-content: space-between;">
          Notifications <span style="font-size: 11px; color: var(--maroon); cursor: pointer;" onclick="clearNotifications()">Mark all as read</span>
        </h4>
        <div id="notif-list" style="display: flex; flex-direction: column; gap: 12px;"></div>
      </div>
    </div>
  `;

  const bellElement = Array.from(topbarRight.children).find(el => el.textContent.includes('🔔'));
  if (bellElement) bellElement.outerHTML = bellHTML;

  const bell = document.getElementById('notif-bell');
  if (bell) {
    bell.addEventListener('click', (e) => {
      e.stopPropagation();
      const dropdown = document.getElementById('notif-dropdown');
      dropdown.style.display = dropdown.style.display === 'block' ? 'none' : 'block';
    });
  }

  generateNotifications();
}

function generateNotifications() {
  const listEl = document.getElementById('notif-list');
  const badge = document.getElementById('notif-badge');
  if (!listEl) return;

  const isRead = sessionStorage.getItem('notifs-read') === 'true';
  const all = typeof households !== 'undefined' ? getScopedHouseholds(households) : [];
  const verified = all.filter(hh => (localStorage.getItem('record_' + hh.id) || 'Unverified') === 'Verified');

  if (verified.length === 0) {
    listEl.innerHTML = '<div style="font-size: 13px; color: var(--text-muted); text-align: center; padding: 20px 0;">You\'re all caught up!</div>';
    if (badge) badge.style.display = 'none';
    return;
  }

  if (!isRead && badge) badge.style.display = 'block';
  listEl.innerHTML = `
    <div style="background: #FEF3C7; border: 1px solid #FCD34D; padding: 12px; border-radius: 6px; cursor: pointer;" onclick="window.location.href='revalidation.html'">
      <div style="font-size: 13px; font-weight: 600; color: #92400E; margin-bottom: 4px;">Revalidation Due</div>
      <div style="font-size: 12px; color: #92400E;">${verified.length} verified households are due for review.</div>
      <div style="font-size: 11px; color: #92400E; margin-top: 8px; text-decoration: underline;">Open work queue →</div>
    </div>
  `;
}

function clearNotifications() {
  sessionStorage.setItem('notifs-read', 'true');
  const badge = document.getElementById('notif-badge');
  if (badge) badge.style.display = 'none';
  const dropdown = document.getElementById('notif-dropdown');
  if (dropdown) dropdown.style.display = 'none';
}

window.addEventListener('storage', (e) => {
  if (e.key === 'relay-active-sessions') {
    const sessions = readJSON('relay-active-sessions', {});
    const currentSessionId = sessionStorage.getItem('relay-session-id');
    if (currentSessionId && !sessions[currentSessionId]) {
      alert('⚠️ Your session has been terminated by an administrator or another device.');
      localStorage.removeItem('relay-user');
      localStorage.removeItem('relay-role');
      window.location.href = 'index.html';
    }
  }
});

// -----------------------------------------
// 7. OFFLINE / NETWORK BANNER
// -----------------------------------------
function initNetworkListener() {
  const banner = document.createElement('div');
  banner.id = 'sync-banner';
  banner.className = 'global-banner';
  document.body.prepend(banner);

  const syncedTime = () => {
    const now = new Date();
    return now.getHours().toString().padStart(2, '0') + ':' + now.getMinutes().toString().padStart(2, '0');
  };

  const updateStatus = () => {
    const isOnline = navigator.onLine;
    const queue = readJSON('offline_queue', []);
    const statusCard = document.querySelector('.status-card');

    if (!isOnline) {
      banner.style.display = '';
      document.body.classList.add('has-banner');
      banner.className = 'global-banner offline';
      banner.innerHTML = '⚠️ <strong>Offline Mode:</strong> You can navigate, but changes are saved locally. ' +
        (queue.length > 0 ? '(' + queue.length + ' changes pending)' : '');

      if (statusCard) {
        statusCard.innerHTML = '<div class="status-title" style="color: #F59E0B;"><div class="status-dot" style="background-color: #F59E0B;"></div> Offline Mode</div>Saving locally<br>' + queue.length + ' changes pending';
      }

      // Remember which buttons WE disabled so going online only re-enables those.
      document.querySelectorAll('button.btn-primary').forEach(btn => {
        const text = btn.innerText || '';
        if (text.includes('Save') || text.includes('Submit') || text.includes('Download')) {
          btn.setAttribute('disabled', 'true');
          btn.setAttribute('data-offline-disabled', 'true');
        }
      });
      return;
    }

    banner.style.display = '';
    banner.className = 'global-banner online';

    if (queue.length > 0) {
      banner.innerHTML = '🔄 <strong>Back online.</strong> Synchronizing ' + queue.length + ' changes...';
      if (statusCard) statusCard.innerHTML = '<div class="status-title" style="color: #10B981;"><div class="status-dot"></div> Syncing...</div>Uploading changes<br>Please wait';

      setTimeout(() => {
        localStorage.removeItem('offline_queue');
        banner.innerHTML = '✅ <strong>All changes synced.</strong>';
        document.body.classList.remove('has-banner');
        setTimeout(() => { banner.style.display = 'none'; }, 3000);
        if (statusCard) {
          statusCard.innerHTML = '<div class="status-title"><div class="status-dot"></div> System operational</div>Last synced at ' + syncedTime() + '<br>Household records up to date';
        }
      }, 2000);
    } else {
      banner.style.display = 'none';
      document.body.classList.remove('has-banner');
      if (statusCard) {
        statusCard.innerHTML = '<div class="status-title"><div class="status-dot"></div> System operational</div>Last synced at ' + syncedTime() + '<br>Household records up to date';
      }
    }

    document.querySelectorAll('button[data-offline-disabled]').forEach(btn => {
      btn.removeAttribute('disabled');
      btn.removeAttribute('data-offline-disabled');
    });
  };

  updateStatus();
  window.addEventListener('online', updateStatus);
  window.addEventListener('offline', updateStatus);
}

// -----------------------------------------
// 8. PAGE STARTUP
// -----------------------------------------
document.addEventListener('DOMContentLoaded', () => {
  const currentPath = window.location.pathname.split('/').pop() || 'index.html';
  document.querySelectorAll('.sidebar-nav a').forEach(link => {
    if (link.getAttribute('href') === currentPath) link.classList.add('active');
  });

  updateUserProfile();
  initNetworkListener();
  initNotifications();

  const sidebarLogo = document.querySelector('.sidebar-logo');
  if (sidebarLogo) {
    sidebarLogo.style.cursor = 'pointer';
    sidebarLogo.addEventListener('click', () => { window.location.href = 'dashboard.html'; });
  }

  document.body.addEventListener('click', (e) => {
    // ADD RECORD
    if (e.target.closest('.btn-add-action')) {
      window.location.href = 'add-household.html';
      return;
    }

    // EDIT RECORD (pages read the record from ?id=)
    const editBtn = e.target.closest('.btn-edit-record');
    if (editBtn) {
      const row = editBtn.closest('tr');
      if (row && row.hasAttribute('data-id')) {
        window.location.href = 'add-household.html?id=' + encodeURIComponent(row.getAttribute('data-id'));
      }
      return;
    }

    // REVIEW / VERIFY RECORD
    const verifyBtn = e.target.closest('.btn-verify-action');
    if (verifyBtn) {
      const row = verifyBtn.closest('tr');
      if (row && row.hasAttribute('data-id')) {
        const id = row.getAttribute('data-id');
        localStorage.setItem('selected_household', id);
        window.location.href = 'review.html?id=' + encodeURIComponent(id);
      }
      return;
    }

    if (e.target.closest('.page-btn')) alert('Page changed! (Simulated pagination)');
  });

  document.addEventListener('click', (e) => {
    const dropdown = document.getElementById('notif-dropdown');
    if (dropdown && dropdown.style.display === 'block' && !e.target.closest('#notif-container')) {
      dropdown.style.display = 'none';
    }
  });
});
