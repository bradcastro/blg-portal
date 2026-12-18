// ─────────────────────────────────────────────────────────────────────────
// BLG report and hierarchy helpers.
//
// If these functions are already in the Apps Script project, replace the old
// copies. Do not paste a second copy, and do not add a time-driven trigger.
// Deploy a new web-app version after replacing them. GitHub Pages does not
// update this script.
//
// WEEKLY EMAIL IS NOT IMPLEMENTED HERE.
// Do not add MailApp, GmailApp, or a clock trigger in this file.
// When a weekly send is later approved, each leader may receive only the
// groups from groupsAuthorizedForLeader_ for that leader's own UID:
//   - active groups they currently lead, plus
//   - only when Role is exactly "Hub Pastor", active groups currently led by
//     people whose ReportsTo value is exactly that hub's BLG ID.
// Approved GroupAssignments also grant scoped supervision without ownership changes.
// The network is one level deep. Referral Leader UID, Original Owner UID, and
// a browser's local pastor list are not relationships. A ReportsTo cell counts
// only when it is BLG-#####; a monthly-metric number in that column does not.
// Weekday, time, timezone, sender account, and whether a person reviews the
// report before it is sent are still unresolved. Do not guess them here.
//
// Leaders sheet header note (verified, not assumed):
// Column M can contain one cell "Role<tab>ReportsTo UID", and column N's
// header can be a monthly metric while its values are supervisor UIDs.
// resolveLeaderColumns_ reads Role from that cell and ReportsTo from the next
// column. Split headers "Role" and "ReportsTo UID" are also recognized.
// ─────────────────────────────────────────────────────────────────────────

var L_UID = 1;
var L_FIRST = 2;
var L_LAST = 3;
var L_ROLE = 13;
var L_REPORTS_TO = 14;

function isLeaderUid_(value) {
  return /^BLG-\d{5}$/.test(String(value == null ? '' : value).trim());
}

function isGroupActive_(active) {
  // Deployed reports skip only boolean false and the text "false".
  // The Groups sheet stores Active as YES/NO text, so "YES" stays included.
  // "NO" is not excluded today; keep that until the column is explicitly remapped.
  if (active === false) return false;
  if (String(active).toLowerCase() === 'false') return false;
  return true;
}

function isHubPastor_(leader) {
  return String(leader && leader.role == null ? '' : leader.role).trim() === 'Hub Pastor';
}

function supervisorUid_(leader) {
  var value = String(leader && leader.reportsTo == null ? '' : leader.reportsTo).trim();
  return isLeaderUid_(value) ? value : '';
}

function normalizeHeader_(value) {
  return String(value == null ? '' : value).replace(/[\t\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

function resolveLeaderColumns_(headers) {
  var cols = { uid: 0, first: 1, last: 2, country: 5, city: 7, role: 12, reportsTo: 13 };
  var list = headers || [];
  for (var i = 0; i < list.length; i++) {
    var norm = normalizeHeader_(list[i]);
    if (norm === 'first name') cols.first = i;
    else if (norm === 'last name') cols.last = i;
    else if (norm === 'country') cols.country = i;
    else if (norm === 'city') cols.city = i;
    else if (norm === 'leader uid' || norm === 'uid' || norm === 'blg uid') cols.uid = i;
    else if (norm === 'role' || norm === 'leader role') cols.role = i;
    else if (norm.indexOf('role') === 0 && norm.indexOf('report') !== -1) {
      cols.role = i;
      cols.reportsTo = i + 1;
    }
    if (norm === 'reports to uid' || norm === 'reports to' || norm === 'reportsto uid' || norm === 'supervisor uid') {
      cols.reportsTo = i;
    }
  }
  return cols;
}

function resolveGroupColumns_(headers) {
  var cols = { uid: 0, leader: 1, name: 2, country: 3, state: 4, city: 5, created: 6, active: 7, originalOwner: 8 };
  var list = headers || [];
  for (var i = 0; i < list.length; i++) {
    var norm = normalizeHeader_(list[i]);
    if (norm === 'group uid') cols.uid = i;
    else if (norm === 'current leader uid' || norm === 'leader uid') cols.leader = i;
    else if (norm === 'group name') cols.name = i;
    else if (norm === 'country') cols.country = i;
    else if (norm.indexOf('state') === 0) cols.state = i;
    else if (norm === 'city') cols.city = i;
    else if (norm === 'created date' || norm === 'created') cols.created = i;
    else if (norm === 'active') cols.active = i;
    else if (norm === 'original owner uid') cols.originalOwner = i;
  }
  return cols;
}

function resolveCheckinColumns_(headers) {
  var cols = { groupUid: 0, attendees: 1, meetingDate: 2, week: 3, submittedAt: 4 };
  var list = headers || [];
  for (var i = 0; i < list.length; i++) {
    var norm = normalizeHeader_(list[i]);
    if (norm === 'group uid') cols.groupUid = i;
    else if (norm === 'attendee count' || norm === 'attendees') cols.attendees = i;
    else if (norm === 'meeting date') cols.meetingDate = i;
    else if (norm === 'week') cols.week = i;
    else if (norm === 'submitted at') cols.submittedAt = i;
  }
  return cols;
}

function trimName_(first, last) {
  return String((first || '') + ' ' + (last || '')).replace(/\s+/g, ' ').trim();
}

function groupsAuthorizedForLeader_(viewerUid, leaders, groups, assignments) {
  var id = String(viewerUid == null ? '' : viewerUid).trim();
  var viewer = null;
  var list = leaders || [];
  for (var i = 0; i < list.length; i++) {
    if (String(list[i].uid == null ? '' : list[i].uid).trim() === id) viewer = list[i];
  }
  if (!viewer) return [];
  var allowedLeaders = {};
  allowedLeaders[id] = true;
  if (isHubPastor_(viewer)) {
    for (var j = 0; j < list.length; j++) {
      if (supervisorUid_(list[j]) === id) {
        allowedLeaders[String(list[j].uid == null ? '' : list[j].uid).trim()] = true;
      }
    }
  }
  var supervised = {};
  (assignments || []).forEach(function (link) {
    if (link.status === 'APPROVED' && allowedLeaders[link.supervisorUid]) supervised[link.groupUid] = true;
  });
  var result = [];
  var groupList = groups || [];
  for (var g = 0; g < groupList.length; g++) {
    var group = groupList[g];
    if (!isGroupActive_(group.active)) continue;
    if (!allowedLeaders[String(group.leaderUid == null ? '' : group.leaderUid).trim()] && (!supervised[group.uid] || String(group.active).trim().toUpperCase() === 'NO')) continue;
    result.push(group);
  }
  return result;
}

function presentNetwork_(viewerUid, leaders, groups, assignments, showAllMemberships) {
  var id = String(viewerUid == null ? '' : viewerUid).trim();
  var viewer = null;
  var list = leaders || [];
  for (var i = 0; i < list.length; i++) {
    if (String(list[i].uid == null ? '' : list[i].uid).trim() === id) viewer = list[i];
  }
  var allowed = groupsAuthorizedForLeader_(viewerUid, leaders, groups, assignments);
  var directGroups = [];
  var byLeader = {};
  for (var g = 0; g < allowed.length; g++) {
    var group = allowed[g];
    var copy = {
      uid: String(group.uid == null ? '' : group.uid).trim(),
      leaderUid: String(group.leaderUid == null ? '' : group.leaderUid).trim(),
      name: group.name ? String(group.name) : '',
      city: group.city ? String(group.city) : '',
      country: group.country ? String(group.country) : '',
      created: group.created ? String(group.created) : ''
    };
    var supervisor = copy.leaderUid === id ? id : '';
    var links = (assignments || []).filter(function (link) { return link.status === 'APPROVED' && link.groupUid === copy.uid; });
    // Dashboard membership can overlap; the separately authorized reporting list stays unique.
    if (showAllMemberships && viewer && isHubPastor_(viewer)) {
      var linkActive = String(group.active).trim().toUpperCase() !== 'NO';
      if (copy.leaderUid === id || (linkActive && links.some(function (link) { return link.supervisorUid === id; }))) directGroups.push(copy);
      list.forEach(function (person) {
        if (person.uid === id || supervisorUid_(person) !== id) return;
        if (person.uid !== copy.leaderUid && !(linkActive && links.some(function (link) { return link.supervisorUid === person.uid; }))) return;
        if (!byLeader[person.uid]) byLeader[person.uid] = [];
        if (!byLeader[person.uid].some(function (g) { return g.uid === copy.uid; })) byLeader[person.uid].push(copy);
      });
      continue;
    }
    if (!supervisor && links.some(function (link) { return link.supervisorUid === id; })) supervisor = id;
    if (!supervisor && viewer && isHubPastor_(viewer)) {
      var candidates = list.filter(function (person) { return person.uid !== id && supervisorUid_(person) === id; });
      var owner = candidates.find(function (person) { return person.uid === copy.leaderUid; });
      var linked = candidates.find(function (person) { return links.some(function (link) { return link.supervisorUid === person.uid; }); });
      supervisor = owner ? owner.uid : linked ? linked.uid : '';
    }
    if (supervisor === id) directGroups.push(copy);
    else if (supervisor) {
      if (!byLeader[supervisor]) byLeader[supervisor] = [];
      byLeader[supervisor].push(copy);
    }
  }
  var subordinates = [];
  if (viewer && isHubPastor_(viewer)) {
    for (var s = 0; s < list.length; s++) {
      var leaderId = String(list[s].uid == null ? '' : list[s].uid).trim();
      if (!leaderId || leaderId === id) continue;
      if (supervisorUid_(list[s]) !== id) continue;
      subordinates.push({
        uid: leaderId,
        first: list[s].first || list[s].firstName || '',
        last: list[s].last || list[s].lastName || '',
        city: list[s].city ? String(list[s].city) : '',
        country: list[s].country ? String(list[s].country) : '',
        groups: byLeader[leaderId] || []
      });
    }
  }
  return { directGroups: directGroups, subordinates: subordinates };
}

function registrySpreadsheet_() {
  // Web apps may not have an active spreadsheet; use the existing project ID if defined.
  if (typeof SHEET_ID !== 'undefined' && SHEET_ID) return SpreadsheetApp.openById(SHEET_ID);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Registry spreadsheet is not configured.');
  return ss;
}

function readSheet_(name) {
  var sheet = registrySpreadsheet_().getSheetByName(name);
  if (!sheet) return null;
  var values = sheet.getDataRange().getValues();
  var rows = [];
  for (var i = 1; i < values.length; i++) rows.push(values[i]);
  return { sheet: sheet, headers: values[0] || [], rows: rows };
}

function mapLeaders_(table) {
  var cols = resolveLeaderColumns_(table.headers);
  var out = [];
  for (var i = 0; i < table.rows.length; i++) {
    var row = table.rows[i];
    var uid = String(row[cols.uid] || '').trim();
    if (!uid) continue;
    out.push({
      uid: uid,
      first: row[cols.first] || '',
      last: row[cols.last] || '',
      role: row[cols.role] || '',
      reportsTo: row[cols.reportsTo] || '',
      city: row[cols.city] || '',
      country: row[cols.country] || '',
      rowIndex: i + 2
    });
  }
  return out;
}

function mapGroups_(table) {
  if (!table) return [];
  var cols = resolveGroupColumns_(table.headers);
  var out = [];
  for (var i = 0; i < table.rows.length; i++) {
    var row = table.rows[i];
    var uid = String(row[cols.uid] || '').trim();
    if (!uid) continue;
    out.push({
      uid: uid,
      leaderUid: String(row[cols.leader] || '').trim(),
      name: row[cols.name] || '',
      city: row[cols.city] || '',
      country: row[cols.country] || '',
      created: row[cols.created] || '',
      active: row[cols.active]
    });
  }
  return out;
}

function dateKey_(value) {
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  var match = String(value == null ? '' : value).match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
}

function findLeaderByUID_(uid) {
  var table = readSheet_('Leaders');
  if (!table) return null;
  var leaders = mapLeaders_(table);
  var id = String(uid == null ? '' : uid).trim();
  for (var i = 0; i < leaders.length; i++) {
    if (leaders[i].uid === id) {
      return { row: table.rows[leaders[i].rowIndex - 2], rowIndex: leaders[i].rowIndex, leader: leaders[i] };
    }
  }
  return null;
}

function recentCheckinCounts_(checkinsTable) {
  var counts = {};
  if (!checkinsTable) return counts;
  var cols = resolveCheckinColumns_(checkinsTable.headers);
  var weekStart = new Date(new Date().getTime() - 7 * 24 * 60 * 60 * 1000);
  for (var i = 0; i < checkinsTable.rows.length; i++) {
    var row = checkinsTable.rows[i];
    var uid = String(row[cols.groupUid] || '').trim();
    var raw = row[cols.meetingDate];
    var when = Object.prototype.toString.call(raw) === '[object Date]' ? raw : new Date(raw);
    if (!uid || isNaN(when.getTime()) || when < weekStart) continue;
    counts[uid] = (counts[uid] || 0) + 1;
  }
  return counts;
}

function withCheckinCounts_(groups, counts, leaders) {
  var out = [];
  for (var i = 0; i < groups.length; i++) {
    out.push({
      uid: groups[i].uid,
      name: groups[i].name || '',
      city: groups[i].city || '',
      country: groups[i].country || '',
      leaderUid: groups[i].leaderUid,
      leaderName: (function(){ var person = (leaders || []).find(function(l){ return l.uid === groups[i].leaderUid; }); return person ? trimName_(person.first, person.last) : ''; })(),
      checkinsThisWeek: counts[groups[i].uid] || 0
    });
  }
  return out;
}

function buildHierarchyResponse_(uid) {
  var leadersTable = readSheet_('Leaders');
  if (!leadersTable) return { success: false, message: 'Leader not found' };
  var leaders = mapLeaders_(leadersTable);
  var id = String(uid == null ? '' : uid).trim();
  var viewer = null;
  for (var i = 0; i < leaders.length; i++) {
    if (leaders[i].uid === id) viewer = leaders[i];
  }
  if (!viewer) return { success: false, message: 'Leader not found' };
  var network = presentNetwork_(id, leaders, mapGroups_(readSheet_('Groups')), readGroupAssignments_());
  var counts = recentCheckinCounts_(readSheet_('Checkins'));
  if (isHubPastor_(viewer)) {
    var pastors = [];
    for (var p = 0; p < network.subordinates.length; p++) {
      var sub = network.subordinates[p];
      pastors.push({
        uid: sub.uid,
        firstName: sub.first || '',
        lastName: sub.last || '',
        city: sub.city || '',
        country: sub.country || '',
        groups: withCheckinCounts_(sub.groups, counts, leaders)
      });
    }
    return {
      success: true,
      role: 'Hub Pastor',
      partnerPastors: pastors,
      directGroups: withCheckinCounts_(network.directGroups, counts, leaders)
    };
  }
  var supervisor = supervisorUid_(viewer);
  var hubPastor = null;
  if (supervisor) {
    for (var h = 0; h < leaders.length; h++) {
      if (leaders[h].uid === supervisor) {
        hubPastor = { uid: supervisor, firstName: leaders[h].first || '', lastName: leaders[h].last || '' };
        break;
      }
    }
  }
  return {
    success: true,
    role: 'Partner Pastor',
    groups: withCheckinCounts_(network.directGroups, counts, leaders),
    hubPastor: hubPastor
  };
}

function handleGetHierarchy_(uid) {
  return buildHierarchyResponse_(uid);
}

function buildHubPastorHierarchy_(hubUID) {
  return buildHierarchyResponse_(hubUID);
}

function buildPartnerPastorHierarchy_(ppUID) {
  return buildHierarchyResponse_(ppUID);
}

function getGroupsForLeader_(leaderUID, groupsData) {
  var headers = groupsData && groupsData.length ? groupsData[0] : [];
  var rows = [];
  for (var i = 1; i < (groupsData || []).length; i++) rows.push(groupsData[i]);
  var groups = mapGroups_({ headers: headers, rows: rows });
  var counts = recentCheckinCounts_(readSheet_('Checkins'));
  var id = String(leaderUID == null ? '' : leaderUID).trim();
  var out = [];
  for (var g = 0; g < groups.length; g++) {
    if (groups[g].leaderUid !== id || !isGroupActive_(groups[g].active)) continue;
    out.push({
      uid: groups[g].uid,
      name: groups[g].name || '',
      city: groups[g].city || '',
      country: groups[g].country || '',
      checkinsThisWeek: counts[groups[g].uid] || 0
    });
  }
  return out;
}

function handleAssignReportsTo_(leaderUID, supervisorUID) {
  if (!isLeaderUid_(leaderUID) || !isLeaderUid_(supervisorUID)) {
    return { success: false, message: 'Leader not found' };
  }
  var table = readSheet_('Leaders');
  if (!table) return { success: false, message: 'Leader not found' };
  var leaders = mapLeaders_(table);
  var supervisor = null;
  var leader = null;
  var supervisorId = String(supervisorUID).trim();
  var leaderId = String(leaderUID).trim();
  for (var i = 0; i < leaders.length; i++) {
    if (leaders[i].uid === supervisorId) supervisor = leaders[i];
    if (leaders[i].uid === leaderId) leader = leaders[i];
  }
  if (!supervisor) return { success: false, message: 'Supervisor not found' };
  if (!isHubPastor_(supervisor)) return { success: false, message: 'The specified leader is not a Hub Pastor' };
  if (!leader) return { success: false, message: 'Leader not found' };
  var cols = resolveLeaderColumns_(table.headers);
  table.sheet.getRange(leader.rowIndex, cols.reportsTo + 1).setValue(supervisorId);
  SpreadsheetApp.flush();
  return { success: true, message: 'Assignment saved' };
}

function handleGetCheckinReport_(uid, startDate, endDate) {
  var leadersTable = readSheet_('Leaders');
  if (!leadersTable) return { success: false, rows: [], message: 'Leader not found' };
  var leaders = mapLeaders_(leadersTable);
  var id = String(uid == null ? '' : uid).trim();
  var viewer = null;
  var names = {};
  for (var i = 0; i < leaders.length; i++) {
    names[leaders[i].uid] = trimName_(leaders[i].first, leaders[i].last);
    if (leaders[i].uid === id) viewer = leaders[i];
  }
  if (!viewer) return { success: false, rows: [], message: 'Leader not found' };
  var allowed = groupsAuthorizedForLeader_(id, leaders, mapGroups_(readSheet_('Groups')), readGroupAssignments_());
  var allowedIds = {};
  var groupInfo = {};
  for (var g = 0; g < allowed.length; g++) {
    allowedIds[allowed[g].uid] = true;
    groupInfo[allowed[g].uid] = allowed[g];
  }
  var checkinsTable = readSheet_('Checkins');
  if (!checkinsTable) return { success: true, rows: [] };
  var cols = resolveCheckinColumns_(checkinsTable.headers);
  var start = dateKey_(startDate);
  var end = dateKey_(endDate);
  var rows = [];
  for (var c = 0; c < checkinsTable.rows.length; c++) {
    var row = checkinsTable.rows[c];
    var groupUid = String(row[cols.groupUid] || '').trim();
    var day = dateKey_(row[cols.meetingDate]);
    if (!allowedIds[groupUid] || !day || (start && day < start) || (end && day > end)) continue;
    var leaderUid = groupInfo[groupUid].leaderUid;
    rows.push({
      date: day,
      groupUID: groupUid,
      groupName: groupInfo[groupUid].name || groupUid,
      leaderUID: leaderUid,
      leaderName: names[leaderUid] || leaderUid,
      attendees: row[cols.attendees] || 0,
      week: row[cols.week] || ''
    });
  }
  rows.sort(function (a, b) {
    if (a.date === b.date) return 0;
    return a.date < b.date ? 1 : -1;
  });
  return { success: true, rows: rows };
}

// Scoped inactive list for a future deploy. The copy currently published as
// getInactiveGroups ignores the leader and returns every group. Do not point
// the portal at that handler. Replace it with this function, which returns
// only groupsAuthorizedForLeader_, then deploy a new web-app version.
// This function does not send email.
function handleGetInactiveGroups_(uid, weeks) {
  var leadersTable = readSheet_('Leaders');
  if (!leadersTable) return { success: false, scoped: true, groups: [], message: 'Leader not found' };
  var leaders = mapLeaders_(leadersTable);
  var id = String(uid == null ? '' : uid).trim();
  var viewer = null;
  for (var i = 0; i < leaders.length; i++) {
    if (leaders[i].uid === id) viewer = leaders[i];
  }
  if (!viewer) return { success: false, scoped: true, groups: [], message: 'Leader not found' };
  var network = presentNetwork_(id, leaders, mapGroups_(readSheet_('Groups')), readGroupAssignments_());
  var scope = [];
  for (var d = 0; d < network.directGroups.length; d++) {
    var own = network.directGroups[d];
    scope.push({
      uid: own.uid,
      name: own.name,
      city: own.city,
      country: own.country,
      leaderUID: own.leaderUid,
      leaderName: (function(){ var p = leaders.find(function(l){ return l.uid === own.leaderUid; }); return p ? trimName_(p.first, p.last) : own.leaderUid; })(),
      created: own.created || ''
    });
  }
  for (var s = 0; s < network.subordinates.length; s++) {
    var sub = network.subordinates[s];
    for (var g = 0; g < sub.groups.length; g++) {
      scope.push({
        uid: sub.groups[g].uid,
        name: sub.groups[g].name,
        city: sub.groups[g].city,
        country: sub.groups[g].country,
        leaderUID: sub.groups[g].leaderUid,
        leaderName: (function(){ var p = leaders.find(function(l){ return l.uid === sub.groups[g].leaderUid; }); return p ? trimName_(p.first, p.last) : sub.groups[g].leaderUid; })(),
        created: sub.groups[g].created || ''
      });
    }
  }
  var days = Number(weeks);
  if (!isFinite(days) || days < 0) days = 4;
  var cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - (days * 7));
  var cutoff = Utilities.formatDate(cutoffDate, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var recent = {};
  var checkinsTable = readSheet_('Checkins');
  if (checkinsTable) {
    var cols = resolveCheckinColumns_(checkinsTable.headers);
    for (var c = 0; c < checkinsTable.rows.length; c++) {
      var row = checkinsTable.rows[c];
      var groupUid = String(row[cols.groupUid] || '').trim();
      var day = dateKey_(row[cols.meetingDate]);
      if (groupUid && day && day >= cutoff) recent[groupUid] = true;
    }
  }
  var inactive = [];
  for (var n = 0; n < scope.length; n++) {
    if (!recent[scope[n].uid]) inactive.push(scope[n]);
  }
  return { success: true, scoped: true, uid: id, cutoffDate: cutoff, groups: inactive };
}

function collectGroupUIDs_(uid) {
  var leadersTable = readSheet_('Leaders');
  if (!leadersTable) return {};
  var allowed = groupsAuthorizedForLeader_(uid, mapLeaders_(leadersTable), mapGroups_(readSheet_('Groups')), readGroupAssignments_());
  var result = {};
  for (var i = 0; i < allowed.length; i++) result[allowed[i].uid] = true;
  return result;
}

// ─────────────────────────────────────────────────────────────────────────
// WIRE THESE INTO doGet / doPost. Do not add getAllHierarchy.
// Do not add a trigger or a MailApp call.
//
// doGet:
//   case 'getHierarchy':
//     return jsonResponse_(handleGetHierarchy_(params.uid));
//   case 'getCheckinReport':
//     return jsonResponse_(handleGetCheckinReport_(params.uid, params.startDate, params.endDate));
//   case 'getInactiveGroups':
//     // Replace the old unscoped handler with this one before deploying.
//     return jsonResponse_(handleGetInactiveGroups_(params.uid, params.weeks));
//
// doPost:
//   case 'assignReportsTo':
//     return jsonResponse_(handleAssignReportsTo_(body.leaderUID, body.supervisorUID));
// ─────────────────────────────────────────────────────────────────────────


// ── Group supervision (no ownership transfer) ──
// The public portal can request a link, but only a spreadsheet editor can
// approve it. Never use a public ID alone to grant cross-owner report access.
var ASSIGNMENT_HEADERS_ = ['Supervisor UID', 'Group UID', 'Status', 'Requested At', 'Removal Requested At'];

function readGroupAssignments_() {
  var table = readSheet_('GroupAssignments');
  if (!table) return [];
  if (ASSIGNMENT_HEADERS_.some(function (header, i) { return table.headers[i] !== header; })) {
    throw new Error('GroupAssignments headers do not match expected layout');
  }
  return table.rows.map(function (row) {
    return { supervisorUid: String(row[0] || '').trim(), groupUid: String(row[1] || '').trim(),
      status: String(row[2] || '').trim().toUpperCase(), removalRequested: !!row[4] };
  }).filter(function (link) { return isLeaderUid_(link.supervisorUid) && isLeaderUid_(link.groupUid); });
}

// Run manually as spreadsheet administrator once; safe for existing data.
function setupGroupAssignments() {
  var ss = registrySpreadsheet_();
  var sheet = ss.getSheetByName('GroupAssignments');
  if (!sheet) {
    sheet = ss.insertSheet('GroupAssignments');
    sheet.getRange(1, 1, 1, ASSIGNMENT_HEADERS_.length).setValues([ASSIGNMENT_HEADERS_]);
    sheet.setFrozenRows(1);
  }
  readGroupAssignments_();
}

function handleGroupAssignmentRequest_(body) {
  if (body.type === 'requestGroupAssignment' && body.recoveryVersion === 2) return handleDeviceRecovery_(body);
  var id = String(body.supervisorUid || '').trim().toUpperCase();
  var groupId = String(body.groupUid || '').trim().toUpperCase().replace(/^GRP-/, 'BLG-');
  if (!isLeaderUid_(id) || !isLeaderUid_(groupId)) return { success: false, message: 'Invalid leader or group ID.' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var leaders = mapLeaders_(readSheet_('Leaders'));
    var person = leaders.find(function (l) { return l.uid === id; });
    var group = mapGroups_(readSheet_('Groups')).find(function (g) { return g.uid === groupId; });
    if (!person || (person.role !== 'Partner Pastor' && person.role !== 'Hub Pastor')) return { success: false, message: 'Pastor not found.' };
    if (!group || !isGroupActive_(group.active) || String(group.active).trim().toUpperCase() === 'NO') return { success: false, message: 'Active group not found.' };
    if (group.leaderUid === id) return { success: true, status: 'OWNED' };
    readGroupAssignments_();
    var table = readSheet_('GroupAssignments');
    if (!table) return { success: false, message: 'Supervision is not configured yet.' };
    var index = table.rows.findIndex(function (r) { return String(r[0]).trim() === id && String(r[1]).trim() === groupId; });
    if (body.type === 'requestGroupRemoval') {
      if (index < 0) return { success: false, message: 'No supervision request found.' };
      // Removal of approved access is a request too, not an unauthenticated revocation.
      table.sheet.getRange(index + 2, 5).setValue(new Date());
      SpreadsheetApp.flush();
      return { success: true, status: 'REMOVAL_REQUESTED' };
    }
    if (index >= 0) return { success: true, status: String(table.rows[index][2]).trim().toUpperCase() };
    table.sheet.appendRow([id, groupId, 'PENDING', new Date(), '']);
    SpreadsheetApp.flush();
    return { success: true, status: 'PENDING' };
  } finally { lock.releaseLock(); }
}

function handleGetHubDashboard_(uid) {
  var id = String(uid || '').trim().toUpperCase();
  var table = readSheet_('Leaders');
  if (!table) return { success: false, message: 'Leader not found.' };
  var leaders = mapLeaders_(table);
  var viewer = leaders.find(function (l) { return l.uid === id; });
  if (!viewer) return { success: false, message: 'Leader not found.' };
  // Fail clearly if setup has not happened; do not turn a deployment failure into an empty group list.
  if (!readSheet_('GroupAssignments')) return { success: false, message: 'Supervision setup is not complete.' };
  var groups = mapGroups_(readSheet_('Groups'));
  var links = readGroupAssignments_();
  var network = presentNetwork_(id, leaders, groups, links, true);
  var listed = presentLeaderGroups_(id, leaders, groups, links);
  if (!listed.success) return listed;
  var requests = links.filter(function (link) { return link.supervisorUid === id; });
  return { success: true, supervisionVersion: 1, role: listed.role,
    directGroups: network.directGroups, partnerPastors: network.subordinates,
    groups: listed.groups, requests: requests };
}

// Wire into existing dispatchers (retain every other case):
// doGet case 'getHubDashboard': return jsonResponse_(handleGetHubDashboard_(params.uid));
// doPost case 'requestGroupAssignment':
// doPost case 'requestGroupRemoval': return jsonResponse_(handleGroupAssignmentRequest_(body));


// ── Automatic recovery of device-only relationships ──
// The browser sends only IDs and role labels, never contact details or attendance.
// BLG uses trust-based self-confirmation, not authenticated authority.
// Preview is read-only for relationships; explicit confirmation saves valid links.
// Run setupRecoveryRegistry once as an editor. RecoveryRequests is an audit log.
var RECOVERY_HEADERS_ = ['Recovery Key','Reported By','Relationship','Subject UID','Target','Decision','Review Note','Received At','Processed At'];
var SYNC_HEADERS_ = ['Sync Key','Leader UID','First Sync','Last Sync','Candidates','New Requests','Existing / Matching','Invalid'];
function recoveryTable_(name, headers) {
  var table = readSheet_(name);
  if (!table || headers.some(function(h,i){return table.headers[i] !== h;})) throw new Error('Recovery setup required: ' + name);
  return table;
}
function setupRecoveryRegistry() {
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var ss = registrySpreadsheet_();
    [['RecoveryRequests',RECOVERY_HEADERS_],['SyncLog',SYNC_HEADERS_]].forEach(function(spec){
      var sh = ss.getSheetByName(spec[0]);
      if (!sh) sh = ss.insertSheet(spec[0]);
      if (!sh.getLastRow()) {
        sh.getRange(1,1,1,spec[1].length).setValues([spec[1]]).setBackground('#0F1F3D').setFontColor('#F0C96A').setFontWeight('bold');
        sh.setFrozenRows(1);
        sh.setColumnWidths(1,spec[1].length,150);
        if(spec[0] === 'RecoveryRequests') sh.setColumnWidth(7,360);
      }
      recoveryTable_(spec[0], spec[1]);
    });
    SpreadsheetApp.flush();
    Logger.log('Recovery registry ready');
  } finally { lock.releaseLock(); }
}
function recoveryUid_(value, group) {
  var id = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if(group) id = id.replace(/^GRP-/, 'BLG-');
  return isLeaderUid_(id) ? id : '';
}
function recoveryRole_(v) { return v === 'Partner Pastor' || v === 'Hub Pastor' ? v : ''; }
function recoveryCandidate_(raw) {
  if(!raw || typeof raw !== 'object') return null;
  var kind = raw.kind, subject = recoveryUid_(raw.subject, false), target = '';
  if(kind === 'GROUP') target = recoveryUid_(raw.target, true);
  else if(kind === 'HUB') target = recoveryUid_(raw.target, false);
  else if(kind === 'ROLE') target = recoveryRole_(raw.target);
  else return null;
  if(!subject || !target || (kind === 'HUB' && subject === target)) return null;
  return {kind:kind,subject:subject,target:target,key:[kind,subject,target].join('|')};
}
function recoveryAssessment_(c, leaders, groups, links) {
  var person = leaders.find(function(l){return l.uid === c.subject;});
  if(!person) return {state:'REVIEW',note:'Subject leader not found'};
  if(c.kind === 'ROLE') {
    if(person.role === c.target) return {state:'MATCH',note:'Role already confirmed'};
    return person.role ? {state:'CONFLICT',note:'Existing role differs; do not overwrite'} : {state:'READY',note:'Role missing'};
  }
  if(c.kind === 'HUB') {
    var hub = leaders.find(function(l){return l.uid === c.target;});
    if(!hub) return {state:'REVIEW',note:'Hub leader not found'};
    if(supervisorUid_(person) === c.target) return {state:'MATCH',note:'Hub relationship already present'};
    if(String(person.reportsTo == null ? '' : person.reportsTo).trim()) return {state:'CONFLICT',note:'Existing supervisor or other cell value differs; do not overwrite'};
    if(person.role !== 'Partner Pastor' || hub.role !== 'Hub Pastor') return {state:'REVIEW',note:'Confirm Partner and Hub roles first'};
    var cursor = hub, seen = {};
    while(cursor && !seen[cursor.uid]) {
      if(cursor.uid === person.uid) return {state:'CONFLICT',note:'Would create a cycle'};
      seen[cursor.uid] = true;
      var next = supervisorUid_(cursor);
      cursor = leaders.find(function(l){return l.uid === next;});
    }
    return {state:'READY',note:'Hub relationship missing'};
  }
  var group = groups.find(function(g){return g.uid === c.target;});
  if(!group || !isGroupActive_(group.active) || String(group.active).trim().toUpperCase() === 'NO') return {state:'REVIEW',note:'Group missing or inactive'};
  if(group.leaderUid === c.subject) return {state:'MATCH',note:'Group already owned'};
  var link = links.find(function(l){return l.supervisorUid === c.subject && l.groupUid === c.target;});
  if(link && (link.removalRequested || ['APPROVED','PENDING'].indexOf(link.status) === -1)) return {state:'CONFLICT',note:'Existing declined or removal-requested assignment; do not overwrite'};
  if(link && link.status === 'APPROVED') return {state:'MATCH',note:'Supervision already approved'};
  if(!recoveryRole_(person.role)) return {state:'REVIEW',note:'Confirm pastor role first'};
  return {state:'READY',note:link ? 'Existing pending assignment' : 'Supervision missing'};
}
function applyRecoveredLink_(c, lt, leaders, links) {
  var person = leaders.find(function(l){return l.uid === c.subject;});
  var cols = resolveLeaderColumns_(lt.headers);
  if(c.kind === 'ROLE') {
    lt.sheet.getRange(person.rowIndex,cols.role+1).setValue(c.target);
    person.role = c.target;
  } else if(c.kind === 'HUB') {
    lt.sheet.getRange(person.rowIndex,cols.reportsTo+1).setValue(c.target);
    person.reportsTo = c.target;
  } else {
    var at = readSheet_('GroupAssignments');
    if(!at) throw new Error('GroupAssignments missing');
    var ix = at.rows.findIndex(function(r){return r[0] === c.subject && r[1] === c.target;});
    if(ix < 0) at.sheet.appendRow([c.subject,c.target,'APPROVED',new Date(),'']);
    else at.sheet.getRange(ix+2,3).setValue('APPROVED');
    var old = links.find(function(l){return l.supervisorUid === c.subject && l.groupUid === c.target;});
    if(old) old.status = 'APPROVED';
    else links.push({supervisorUid:c.subject,groupUid:c.target,status:'APPROVED',removalRequested:false});
  }
  SpreadsheetApp.flush();
}
function handleDeviceRecovery_(body) {
  var reporter = recoveryUid_(body.supervisorUid, false);
  if(!reporter || !Array.isArray(body.candidates) || body.candidates.length > 100 || typeof body.confirmed !== 'boolean') return {success:false,message:'Invalid recovery batch'};
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var lt = readSheet_('Leaders'), leaders = mapLeaders_(lt);
    var who = leaders.find(function(l){return l.uid === reporter;});
    if(!who) return {success:false,message:'Leader not found'};
    var groups = mapGroups_(readSheet_('Groups')), links = readGroupAssignments_();
    var requests = recoveryTable_('RecoveryRequests', RECOVERY_HEADERS_), logs = recoveryTable_('SyncLog', SYNC_HEADERS_);
    var known = new Map(requests.rows.map(function(r,i){return [String(r[0]),{row:r,index:i+2}];}));
    var now = new Date(), matching = 0, invalid = 0, applied = 0, blocked = 0, created = 0, seen = new Set(), candidates = [], preview = [];
    body.candidates.forEach(function(raw){
      var c = recoveryCandidate_(raw);
      if(!c || (c.kind === 'ROLE' && c.subject !== reporter) || (c.kind === 'HUB' && c.subject !== reporter && c.target !== reporter)) {invalid++; return;}
      if(seen.has(c.key)) return; seen.add(c.key); candidates.push(c);
    });
    var order = {ROLE:0,HUB:1,GROUP:2};
    candidates.sort(function(a,b){return order[a.kind]-order[b.kind];});
    candidates.forEach(function(c){
      var old = known.get(c.key);
      var a = recoveryAssessment_(c, leaders, groups, links);
      if(a.state === 'MATCH') {matching++; return;}
      // A past successful recovery must not resurrect a subsequently removed or changed link.
      if(old && old.row[5] === 'APPLIED') {blocked++; return;}
      if(!body.confirmed) {
        // Prior unresolved records can be retried when their prerequisites change.
        if(old && old.row[5] === 'BLOCKED' && a.state !== 'READY') {blocked++; return;}
        preview.push({kind:c.kind,subject:c.subject,target:c.target}); return;
      }
      // Nested data may only be applied by the current confirmed Hub of that partner.
      // A newly confirmed hub link in the same batch is processed first.
      if(c.subject !== reporter) {
        var subject = leaders.find(function(l){return l.uid === c.subject;});
        if(who.role !== 'Hub Pastor' || (c.kind === 'GROUP' && (!subject || supervisorUid_(subject) !== reporter))) {
          a = {state:'CONFLICT',note:'Reporter is not the confirmed Hub Pastor of this leader'};
        }
      }
      if(old && old.row[5] === 'BLOCKED' && a.state !== 'READY') {blocked++; return;}
      // Record confirmation before changing authority. Replays remain idempotent.
      var rowIndex;
      if(old) rowIndex = old.index;
      else {
        rowIndex = requests.sheet.getLastRow()+1;
        requests.sheet.getRange(rowIndex,1,1,RECOVERY_HEADERS_.length).setValues([[c.key,reporter,c.kind,c.subject,c.target,'CONFIRMED',a.note,now,'']]);
        created++;
      }
      if(a.state === 'READY') {
        applyRecoveredLink_(c,lt,leaders,links);
        requests.sheet.getRange(rowIndex,6,1,4).setValues([['APPLIED','Pastor self-confirmed; '+a.note,old ? old.row[7] : now,new Date()]]);
        applied++;
      } else {
        requests.sheet.getRange(rowIndex,6,1,4).setValues([['BLOCKED',a.note,old ? old.row[7] : now,new Date()]]);
        blocked++;
      }
    });
    // One audit row per leader/day. Preview cannot modify relationship records.
    var day = Utilities.formatDate(now,Session.getScriptTimeZone(),'yyyy-MM-dd');
    var key = reporter + '|' + day;
    var index = logs.rows.findIndex(function(r){return r[0] === key;});
    if(index < 0) logs.sheet.appendRow([key,reporter,now,now,body.candidates.length,created,matching,invalid]);
    else {
      var prev = logs.rows[index];
      logs.sheet.getRange(index+2,4,1,5).setValues([[now,Math.max(Number(prev[4])||0,body.candidates.length),(Number(prev[5])||0)+created,Math.max(Number(prev[6])||0,matching),Math.max(Number(prev[7])||0,invalid)]]);
    }
    SpreadsheetApp.flush();
    return {success:true,recoveryVersion:2,preview:preview,applied:applied,blocked:blocked,matching:matching,invalid:invalid};
  } finally {lock.releaseLock();}
}
