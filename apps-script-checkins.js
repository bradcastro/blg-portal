// ─────────────────────────────────────────────────────────────────────────
// BLG check-in writes. Paste this into the Apps Script project "BLG API v8"
// as its own file (Checkins.gs). Do not paste it twice.
//
// This file expects the helpers already added from apps-script-additions.js:
//   readSheet_, mapLeaders_, mapGroups_, groupsAuthorizedForLeader_, isLeaderUid_, readGroupAssignments_
// Deploy a new web-app version after wiring the branches below. The web app
// URL stays the same. GitHub Pages does not update this script.
//
// REPLACE the old check-in branch. The old branch keeps one Checkins row per
// group per week label, so a second meeting in that week overwrites the first.
// These handlers keep one row per group per meeting date. A repeated send of
// the same clientRequestId does not write again. The week column is only a
// label (ISO week, Monday-start) and is never the lookup key.
//
// doGet:
//   case 'getLeaderGroups':
//     return jsonResponse_(handleGetLeaderGroups_(params.uid));
//
// doPost:
//   case 'checkin':
//     return jsonResponse_(handleCheckin_(body));
//   case 'batchCheckin':
//     return jsonResponse_(handleBatchCheckin_(body));
//
// Remove the previous check-in code. Do not still upsert by week.
// Do not add a trigger. Do not send email from this file.
// A leaderUid on the request limits the write to groupsAuthorizedForLeader_.
// A cached page that omits leaderUid can still record a group that exists.
// ─────────────────────────────────────────────────────────────────────────

function normCheckinHeader_(value) {
  return String(value == null ? '' : value).replace(/[\t\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

function findCheckinHeader_(headers, names) {
  var list = headers || [];
  for (var i = 0; i < list.length; i++) {
    var norm = normCheckinHeader_(list[i]);
    for (var n = 0; n < names.length; n++) {
      if (norm === names[n]) return i;
    }
  }
  return -1;
}

function pad2_(value) {
  var text = String(value);
  return text.length < 2 ? '0' + text : text;
}

function meetingIso_(value) {
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return value.getFullYear() + '-' + pad2_(value.getMonth() + 1) + '-' + pad2_(value.getDate());
  }
  var match = String(value == null ? '' : value).match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
}

function canonicalUid_(value) {
  var text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim().toUpperCase();
  var match = text.match(/^(?:BLG|GRP)-(\d{1,6})$/);
  if (!match) return text;
  var digits = match[1];
  while (digits.length < 5) digits = '0' + digits;
  return 'BLG-' + digits;
}

function isoWeekKey_(value) {
  var iso = meetingIso_(value);
  if (!iso) return '';
  var parts = iso.split('-');
  var date = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
  if (date.getUTCFullYear() !== Number(parts[0]) || date.getUTCMonth() !== Number(parts[1]) - 1 || date.getUTCDate() !== Number(parts[2])) {
    return '';
  }
  var dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  var isoYear = date.getUTCFullYear();
  var yearStart = new Date(Date.UTC(isoYear, 0, 1));
  var week = Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return isoYear + '-W' + pad2_(week);
}

function blankCheckinRow_(width) {
  var row = [];
  for (var i = 0; i < width; i++) row.push('');
  return row;
}

function writeKnownCheckinFields_(headers, row, item) {
  var pairs = [
    [['group uid'], item.groupUid],
    [['attendee count', 'attendees', 'count'], item.count],
    [['meeting date', 'date'], item.meetingDate],
    [['week'], item.week],
    [['submitted at'], item.submittedAt],
    [['met', 'did the group meet'], item.met],
    [['new people'], item.newPeople],
    [['new people count'], item.newPeopleCount],
    [['decision'], item.decision],
    [['decision notes'], item.decisionNotes],
    [['testimony'], item.testimony],
    [['testimony notes'], item.testimonyNotes],
    [['multiplied', 'multiply'], item.multiplied],
    [['new leader name', 'new leader'], item.newLeaderName],
    [['client request id', 'request id'], item.clientRequestId]
  ];
  for (var i = 0; i < pairs.length; i++) {
    if (pairs[i][1] == null) continue;
    var idx = findCheckinHeader_(headers, pairs[i][0]);
    if (idx >= 0) row[idx] = pairs[i][1];
  }
}

// Pure planner. Week is written onto the row and is not used to find a row.
// Same clientRequestId → duplicate (no second write).
// Same group + meeting date → update that row.
// Otherwise append. Existing BLG-##### values are left as they are.
function planCheckinWrites_(headers, rows, items) {
  var headerRow = (headers || []).slice();
  var data = (rows || []).map(function (row) { return (row || []).slice(); });
  var groupCol = findCheckinHeader_(headerRow, ['group uid']);
  var dateCol = findCheckinHeader_(headerRow, ['meeting date', 'date']);
  if (groupCol < 0 || dateCol < 0) {
    return { ok: false, message: 'Checkins sheet is missing Group UID or Meeting Date.', headers: headerRow, rows: data, results: [] };
  }
  var requestCol = findCheckinHeader_(headerRow, ['client request id', 'request id']);
  if (requestCol < 0) {
    requestCol = headerRow.length;
    headerRow.push('Client Request ID');
  }
  for (var pad = 0; pad < data.length; pad++) {
    while (data[pad].length < headerRow.length) data[pad].push('');
  }
  var requestIds = {};
  var byMeeting = {};
  for (var r = 0; r < data.length; r++) {
    var existingId = String(data[r][requestCol] == null ? '' : data[r][requestCol]).trim();
    if (existingId && requestIds[existingId] == null) requestIds[existingId] = r;
    var existingGroup = String(data[r][groupCol] == null ? '' : data[r][groupCol]).trim();
    var existingDay = meetingIso_(data[r][dateCol]);
    if (existingGroup && existingDay && byMeeting[existingGroup + '|' + existingDay] == null) {
      byMeeting[existingGroup + '|' + existingDay] = r;
    }
  }
  var results = [];
  for (var i = 0; i < (items || []).length; i++) {
    var item = items[i] || {};
    var gid = String(item.groupUid || '').trim();
    var day = meetingIso_(item.meetingDate);
    var rid = String(item.clientRequestId || '').trim();
    if (!gid || !day) {
      results.push({ index: i, action: 'reject', message: 'Group and meeting date are required.' });
      continue;
    }
    if (rid && requestIds[rid] != null) {
      results.push({ index: i, action: 'duplicate', rowIndex: requestIds[rid] });
      continue;
    }
    var key = gid + '|' + day;
    if (byMeeting[key] != null) {
      var rowIndex = byMeeting[key];
      writeKnownCheckinFields_(headerRow, data[rowIndex], item);
      if (rid) requestIds[rid] = rowIndex;
      results.push({ index: i, action: 'update', rowIndex: rowIndex });
      continue;
    }
    var created = blankCheckinRow_(headerRow.length);
    data.push(created);
    var newIndex = data.length - 1;
    writeKnownCheckinFields_(headerRow, data[newIndex], item);
    data[newIndex][groupCol] = gid;
    data[newIndex][dateCol] = day;
    byMeeting[key] = newIndex;
    if (rid) requestIds[rid] = newIndex;
    results.push({ index: i, action: 'append', rowIndex: newIndex });
  }
  return {
    ok: true,
    headers: headerRow,
    rows: data,
    results: results,
    cols: { groupUid: groupCol, meetingDate: dateCol, requestId: requestCol }
  };
}

function checkinRecord_(body) {
  var source = body || {};
  var gid = canonicalUid_(source.groupUid || source.uid);
  var day = meetingIso_(source.meetingDate || source.date);
  var met = source.met === 'YES' || source.met === 'NO' ? source.met : '';
  var count = met === 'NO' ? 0 : (parseInt(source.count, 10) || 0);
  return {
    groupUid: gid,
    meetingDate: day,
    week: isoWeekKey_(day),
    clientRequestId: String(source.clientRequestId || '').trim(),
    count: count,
    submittedAt: new Date(),
    met: met,
    newPeople: source.newPeople === 'YES' ? 'YES' : 'NO',
    newPeopleCount: source.newPeople === 'YES' ? (parseInt(source.newPeopleCount, 10) || 0) : 0,
    decision: source.decision === 'YES' ? 'YES' : 'NO',
    decisionNotes: source.decision === 'YES' ? String(source.decisionNotes || '') : '',
    testimony: source.testimony === 'YES' ? 'YES' : 'NO',
    testimonyNotes: source.testimony === 'YES' ? String(source.testimonyNotes || '') : '',
    multiplied: source.multiplied === 'YES' ? 'YES' : 'NO',
    newLeaderName: source.multiplied === 'YES' ? String(source.newLeaderName || '') : ''
  };
}

function validateCheckinItem_(record, todayIso) {
  if (!/^BLG-\d{5}$/.test(record.groupUid)) return 'Group is required.';
  if (!record.meetingDate) return 'Meeting date is required.';
  if (todayIso && record.meetingDate > todayIso) return 'The meeting date cannot be after today.';
  if (record.met !== 'YES' && record.met !== 'NO') return 'Say whether the group met.';
  if (record.met === 'YES' && !(record.count > 0)) return 'Enter the number of attendees.';
  return '';
}

function presentLeaderGroups_(viewerUid, leaders, groups, assignments) {
  var id = canonicalUid_(viewerUid);
  var list = leaders || [];
  var viewer = null;
  for (var i = 0; i < list.length; i++) {
    if (String(list[i].uid || '').trim() === id) viewer = list[i];
  }
  if (!viewer || typeof groupsAuthorizedForLeader_ !== 'function') {
    return { success: false, message: 'Leader not found' };
  }
  var names = {};
  for (var n = 0; n < list.length; n++) {
    var leaderId = String(list[n].uid || '').trim();
    names[leaderId] = String((list[n].first || '') + ' ' + (list[n].last || '')).replace(/\s+/g, ' ').trim();
  }
  var allowed = groupsAuthorizedForLeader_(id, list, groups || [], assignments);
  var out = [];
  for (var g = 0; g < allowed.length; g++) {
    var group = allowed[g];
    var leaderUid = String(group.leaderUid || '').trim();
    out.push({
      uid: String(group.uid || '').trim(),
      name: group.name ? String(group.name) : '',
      city: group.city ? String(group.city) : '',
      country: group.country ? String(group.country) : '',
      leaderUid: leaderUid,
      leaderName: names[leaderUid] || ''
    });
  }
  var role = String(viewer.role || '').trim() === 'Hub Pastor' ? 'Hub Pastor' : 'Partner Pastor';
  return {
    success: true,
    uid: id,
    first: viewer.first || '',
    last: viewer.last || '',
    role: role,
    groups: out
  };
}

function loadAllowedGroupIds_(leaderUid) {
  if (typeof readSheet_ !== 'function' || typeof mapLeaders_ !== 'function' || typeof groupsAuthorizedForLeader_ !== 'function') {
    return { ok: false, message: 'Leader group list is not available in this script project.' };
  }
  var leadersTable = readSheet_('Leaders');
  if (!leadersTable) return { ok: false, message: 'Leader not found' };
  var presented = presentLeaderGroups_(leaderUid, mapLeaders_(leadersTable), mapGroups_(readSheet_('Groups')), readGroupAssignments_());
  if (!presented.success) return { ok: false, message: presented.message || 'Leader not found' };
  var allowed = {};
  for (var i = 0; i < presented.groups.length; i++) allowed[presented.groups[i].uid] = true;
  return { ok: true, allowed: allowed };
}

function groupExists_(groupUid) {
  if (typeof readSheet_ !== 'function' || typeof mapGroups_ !== 'function') return false;
  var groups = mapGroups_(readSheet_('Groups'));
  var gid = canonicalUid_(groupUid);
  for (var i = 0; i < groups.length; i++) {
    if (String(groups[i].uid || '').trim() === gid) return true;
  }
  return false;
}

function writeCheckins_(records) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Checkins');
  if (!sheet) return { ok: false, message: 'Checkins sheet was not found.' };
  var values = sheet.getDataRange().getValues();
  if (!values || !values.length) return { ok: false, message: 'Checkins sheet has no header row.' };
  var headers = values[0];
  var rows = [];
  for (var i = 1; i < values.length; i++) rows.push(values[i]);
  var plan = planCheckinWrites_(headers, rows, records);
  if (!plan.ok) return { ok: false, message: plan.message };
  if (plan.headers.length !== headers.length) {
    sheet.getRange(1, 1, 1, plan.headers.length).setValues([plan.headers]);
  }
  if (plan.rows.length) {
    sheet.getRange(2, 1, plan.rows.length, plan.headers.length).setValues(padCheckinGrid_(plan.rows, plan.headers.length));
  }
  return { ok: true, results: plan.results };
}

function padCheckinGrid_(rows, width) {
  var grid = [];
  for (var r = 0; r < rows.length; r++) {
    var copy = rows[r].slice();
    while (copy.length < width) copy.push('');
    if (copy.length > width) copy = copy.slice(0, width);
    grid.push(copy);
  }
  return grid;
}

function saveCheckins_(leaderUid, items) {
  var list = items || [];
  if (!list.length) return { success: false, error: 'No check-ins.' };
  if (list.length > 300) return { success: false, error: 'Too many check-ins in one send.' };
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (busy) {
    return { success: false, error: 'The registry is busy. Try again.' };
  }
  try {
    var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
    var leaderId = canonicalUid_(leaderUid || '');
    var allowed = null;
    if (/^BLG-\d{5}$/.test(leaderId)) {
      var gate = loadAllowedGroupIds_(leaderId);
      if (!gate.ok) return { success: false, error: gate.message || 'Leader not found' };
      allowed = gate.allowed;
    }
    var results = new Array(list.length);
    var records = [];
    var recordAt = [];
    for (var i = 0; i < list.length; i++) {
      var record = checkinRecord_(list[i]);
      var problem = validateCheckinItem_(record, today);
      if (!problem && allowed && !allowed[record.groupUid]) problem = 'That group is not led by this leader.';
      if (!problem && !allowed && !groupExists_(record.groupUid)) problem = 'Group not found.';
      if (problem) {
        results[i] = { success: false, error: problem, groupUid: record.groupUid };
        continue;
      }
      records.push(record);
      recordAt.push(i);
    }
    if (records.length) {
      var written = writeCheckins_(records);
      if (!written.ok) return { success: false, error: written.message || 'Could not save check-ins.' };
      for (var w = 0; w < written.results.length; w++) {
        var planned = written.results[w];
        if (planned.action === 'reject') {
          results[recordAt[w]] = { success: false, error: planned.message, groupUid: records[w].groupUid };
          continue;
        }
        results[recordAt[w]] = {
          success: true,
          duplicate: planned.action === 'duplicate',
          action: planned.action,
          groupUid: records[w].groupUid,
          meetingDate: records[w].meetingDate,
          week: records[w].week,
          clientRequestId: records[w].clientRequestId
        };
      }
    }
    var saved = 0;
    for (var s = 0; s < results.length; s++) if (results[s] && results[s].success) saved++;
    return { success: true, saved: saved, results: results };
  } finally {
    lock.releaseLock();
  }
}

function handleCheckin_(body) {
  var source = body || {};
  var saved = saveCheckins_(source.leaderUid, [source]);
  if (!saved.results) return saved;
  return saved.results[0] || saved;
}

function handleBatchCheckin_(body) {
  var source = body || {};
  var items = source.items;
  if (!items || !items.length) return { success: false, error: 'No check-ins.' };
  var saved = saveCheckins_(source.leaderUid, items);
  saved.batch = true;
  return saved;
}

function handleGetLeaderGroups_(uid) {
  if (typeof readSheet_ !== 'function') return { success: false, message: 'Leader not found' };
  var leadersTable = readSheet_('Leaders');
  if (!leadersTable) return { success: false, message: 'Leader not found' };
  return presentLeaderGroups_(uid, mapLeaders_(leadersTable), mapGroups_(readSheet_('Groups')), readGroupAssignments_());
}

if (typeof module === 'object' && module.exports) {
  module.exports = {
    meetingIso_: meetingIso_,
    canonicalUid_: canonicalUid_,
    isoWeekKey_: isoWeekKey_,
    planCheckinWrites_: planCheckinWrites_,
    presentLeaderGroups_: presentLeaderGroups_,
    checkinRecord_: checkinRecord_,
    validateCheckinItem_: validateCheckinItem_
  };
}
