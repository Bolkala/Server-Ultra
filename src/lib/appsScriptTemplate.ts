export const GOOGLE_APPS_SCRIPT_CODE = `// Server Ultra — URL-Free Daily Google Drive Backup & Restore Script
// No Web App deployment or external URL needed!
//
// SETUP (1 minute):
// 1. Open https://script.google.com -> New project
// 2. Paste this entire script and click Save
// 3. Open Project Settings (gear icon) -> Script Properties -> Add:
//    - SUPABASE_URL       = https://YOUR_PROJECT.supabase.co
//    - SUPABASE_ANON_KEY  = your Supabase publishable / anon key
// 4. In the toolbar dropdown, select "setupDailyTrigger" and click Run
//    (Authorizes Google Drive access & schedules automatic daily 00:00 backup).
// 5. Optional: Run "runBackupNow" anytime to trigger an immediate backup,
//    or "restoreLatestBackup" to restore the newest Drive snapshot into Supabase.

const BACKUP_FOLDER_NAME = 'ServerUltraBackups';
const MAX_BACKUPS_TO_KEEP = 3;
const BACKUP_TABLES = [
  'app_users',
  'app_folders',
  'app_items',
  'chat_conversations',
  'chat_messages',
  'permission_requests',
  'system_settings',
];

function getConfig_() {
  const props = PropertiesService.getScriptProperties();
  const supabaseUrl = String(props.getProperty('SUPABASE_URL') || '')
    .trim()
    .replace(/\\/+$/, '')
    .replace(/\\/(rest|storage|auth|graphql|functions|realtime)\\/v1$/i, '')
    .replace(/\\/+$/, '');
  const supabaseKey = String(props.getProperty('SUPABASE_ANON_KEY') || '').trim();
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_ANON_KEY in Script Properties.');
  }
  return { supabaseUrl: supabaseUrl, supabaseKey: supabaseKey };
}

function buildHeaders_(supabaseKey, extra) {
  const headers = { apikey: supabaseKey };
  // Newer sb_publishable_ keys are opaque strings; only send Bearer for JWTs (eyJ...)
  if (supabaseKey.indexOf('eyJ') === 0) {
    headers.Authorization = 'Bearer ' + supabaseKey;
  }
  if (extra) {
    for (var k in extra) {
      if (Object.prototype.hasOwnProperty.call(extra, k)) {
        headers[k] = extra[k];
      }
    }
  }
  return headers;
}

function getOrCreateFolder_() {
  const iter = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME);
  if (iter.hasNext()) return iter.next();
  return DriveApp.createFolder(BACKUP_FOLDER_NAME);
}

function listBackupsSorted_(folder) {
  const files = folder.getFiles();
  const out = [];
  while (files.hasNext()) {
    const f = files.next();
    if (!f.getName().endsWith('.json')) continue;
    out.push({
      file: f,
      id: f.getId(),
      name: f.getName(),
      createdAt: f.getDateCreated().toISOString(),
      size: f.getSize(),
    });
  }
  out.sort(function (a, b) {
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
  return out;
}

function runBackupNow() {
  const cfg = getConfig_();
  const folder = getOrCreateFolder_();
  const tables = {};

  for (var i = 0; i < BACKUP_TABLES.length; i++) {
    const table = BACKUP_TABLES[i];
    const url = cfg.supabaseUrl + '/rest/v1/' + table + '?select=*';
    const res = UrlFetchApp.fetch(url, {
      method: 'get',
      headers: buildHeaders_(cfg.supabaseKey),
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() >= 200 && res.getResponseCode() < 300) {
      tables[table] = JSON.parse(res.getContentText() || '[]');
    } else {
      tables[table] = [];
    }
  }

  const nowIso = new Date().toISOString();
  const snapshot = {
    exportedAt: nowIso,
    appName: 'Server Ultra',
    tables: tables,
  };

  const fileName = 'server-ultra-backup-' + nowIso.replace(/[:.]/g, '-') + '.json';
  const jsonText = JSON.stringify(snapshot, null, 2);
  const created = folder.createFile(fileName, jsonText, MimeType.PLAIN_TEXT);

  // Keep only the last 3 backups in Google Drive
  const all = listBackupsSorted_(folder);
  for (var j = MAX_BACKUPS_TO_KEEP; j < all.length; j++) {
    all[j].file.setTrashed(true);
  }

  function formatSize_(b) {
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(2) + ' KB';
    return (b / (1024 * 1024)).toFixed(2) + ' MB';
  }

  const latestThree = listBackupsSorted_(folder)
    .slice(0, MAX_BACKUPS_TO_KEEP)
    .map(function (b) {
      return {
        id: b.id,
        name: b.name,
        size: formatSize_(b.size),
        bytes: b.size,
        createdAt: b.createdAt,
      };
    });

  // Sync live backup metadata directly into public.system_settings (id = 1)
  const syncRes = UrlFetchApp.fetch(cfg.supabaseUrl + '/rest/v1/system_settings?on_conflict=id', {
    method: 'post',
    contentType: 'application/json',
    headers: buildHeaders_(cfg.supabaseKey, {
      Prefer: 'resolution=merge-duplicates',
    }),
    payload: JSON.stringify({
      id: 1,
      last_backup_at: nowIso,
      last_backup_size: formatSize_(created.getSize()),
      backup_history: latestThree,
    }),
    muteHttpExceptions: true,
  });

  if (syncRes.getResponseCode() >= 300) {
    // Fallback if backup_history column has not been added yet
    UrlFetchApp.fetch(cfg.supabaseUrl + '/rest/v1/system_settings?on_conflict=id', {
      method: 'post',
      contentType: 'application/json',
      headers: buildHeaders_(cfg.supabaseKey, {
        Prefer: 'resolution=merge-duplicates',
      }),
      payload: JSON.stringify({
        id: 1,
        last_backup_at: nowIso,
        last_backup_size: formatSize_(created.getSize()),
      }),
      muteHttpExceptions: true,
    });
  }

  Logger.log('Backup completed: ' + fileName + ' (' + created.getSize() + ' bytes)');
}

function restoreLatestBackup() {
  const cfg = getConfig_();
  const folder = getOrCreateFolder_();
  const backups = listBackupsSorted_(folder);
  if (backups.length === 0) {
    throw new Error('No backup JSON files found in Google Drive folder: ' + BACKUP_FOLDER_NAME);
  }

  const latest = backups[0];
  const parsed = JSON.parse(latest.file.getBlob().getDataAsString('UTF-8'));
  const tables = parsed.tables || parsed;

  for (var i = 0; i < BACKUP_TABLES.length; i++) {
    const table = BACKUP_TABLES[i];
    const rows = tables[table];
    if (!Array.isArray(rows) || rows.length === 0) continue;

    const res = UrlFetchApp.fetch(cfg.supabaseUrl + '/rest/v1/' + table + '?on_conflict=id', {
      method: 'post',
      contentType: 'application/json',
      headers: buildHeaders_(cfg.supabaseKey, {
        Prefer: 'resolution=merge-duplicates',
      }),
      payload: JSON.stringify(rows),
      muteHttpExceptions: true,
    });

    if (res.getResponseCode() >= 300) {
      Logger.log('Restore warning for ' + table + ': HTTP ' + res.getResponseCode() + ' ' + res.getContentText());
    } else {
      Logger.log('Restored ' + table + ': ' + rows.length + ' rows');
    }
  }

  Logger.log('Restore finished from: ' + latest.name);
}

function setupDailyTrigger() {
  // Remove existing triggers for runBackupNow to avoid duplicates
  const existing = ScriptApp.getProjectTriggers();
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].getHandlerFunction() === 'runBackupNow') {
      ScriptApp.deleteTrigger(existing[i]);
    }
  }

  // Schedule daily automatic backup at midnight (00:00)
  ScriptApp.newTrigger('runBackupNow')
    .timeBased()
    .everyDays(1)
    .atHour(0)
    .create();

  Logger.log('Daily midnight trigger created for runBackupNow.');
}`;
