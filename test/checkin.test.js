const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const blg = require('../blg-reports.js');
const checkin = require('../blg-checkin.js');

const root = path.join(__dirname, '..');

function legacyHubWeek(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  const jan1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - jan1) / 86400000 + jan1.getUTCDay() + 1) / 7);
  return d.getUTCFullYear() + '-W' + String(week).padStart(2, '0');
}

function legacyIndexWeek(dateStr) {
  const parts = dateStr.split('-');
  const d = new Date(+parts[0], +parts[1] - 1, +parts[2]);
  const day = d.getDay();
  const mon = new Date(d);
  mon.setDate(d.getDate() - ((day + 6) % 7));
  const jan1 = new Date(mon.getFullYear(), 0, 1);
  const week = Math.ceil(((mon - jan1) / 86400000 + jan1.getDay() + 1) / 7);
  return mon.getFullYear() + '-W' + String(week).padStart(2, '0');
}

function memoryStorage(seed) {
  const data = Object.assign({}, seed || {});
  return {
    getItem: function (key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
    setItem: function (key, value) { data[key] = String(value); },
    removeItem: function (key) { delete data[key]; }
  };
}

test('ISO week keeps a Sunday with the Monday that opened that week', function () {
  assert.equal(checkin.isoWeekKey('2026-12-06'), '2026-W49');
  assert.equal(checkin.isoWeekKey('2026-11-30'), '2026-W49');
  assert.equal(checkin.isoWeekKey('2026-12-07'), '2026-W50');
  assert.equal(legacyHubWeek('2026-12-06'), '2026-W50');
  assert.notEqual(checkin.isoWeekKey('2026-12-06'), legacyHubWeek('2026-12-06'));
  assert.equal(checkin.isoWeekBounds('2026-12-06').start, '2026-11-30');
  assert.equal(checkin.isoWeekBounds('2026-12-06').end, '2026-12-06');
  assert.equal(checkin.weekRangeLabel('2026-12-06'), 'Nov 30 – Dec 6, 2026');
});

test('ISO week follows the Thursday into the next calendar year', function () {
  assert.equal(checkin.isoWeekKey('2025-12-29'), '2026-W01');
  assert.equal(checkin.isoWeekKey('2025-12-31'), '2026-W01');
  assert.equal(checkin.isoWeekKey('2026-01-01'), '2026-W01');
  assert.equal(checkin.isoWeekKey('2025-12-28'), '2025-W52');
  assert.equal(legacyIndexWeek('2025-12-29'), '2025-W53');
  assert.notEqual(checkin.isoWeekKey('2025-12-29'), legacyIndexWeek('2025-12-29'));
  assert.equal(checkin.isoWeekKey('2021-01-01'), '2020-W53');
  assert.equal(checkin.isoWeekKey('not-a-date'), '');
});

test('group numbers look different from leader numbers without changing the stored id', function () {
  assert.equal(checkin.canonicalUid('BLG-00561'), 'BLG-00561');
  assert.equal(checkin.canonicalUid('GRP-561'), 'BLG-00561');
  assert.equal(checkin.leaderLabel('BLG-00561'), 'BLG-00561');
  assert.equal(checkin.groupLabel('BLG-00561'), 'GRP-00561');
  assert.equal(blg.groupLabel('BLG-00561'), checkin.groupLabel('BLG-00561'));
  assert.notEqual(checkin.groupLabel('BLG-00561'), checkin.leaderLabel('BLG-00561'));
});

test('a leader cannot select another leader\'s group that shares the same digits', function () {
  const viewer = { uid: 'BLG-00561', first: 'Amina', last: 'Kollie' };
  const hierarchy = {
    success: true,
    role: 'Partner Pastor',
    groups: [
      { uid: 'BLG-00556', name: 'Morning Listeners', city: 'Buchanan', country: 'Liberia' }
    ]
  };
  const listed = checkin.groupsForCheckin(hierarchy, viewer);
  assert.equal(listed.ok, true);
  assert.deepEqual(listed.groups.map(function (group) { return group.uid; }), ['BLG-00556']);
  assert.equal(checkin.groupIsSelectable(listed.groups, 'BLG-00561'), false);
  assert.equal(checkin.groupIsSelectable(listed.groups, 'BLG-00556'), true);
  const warning = checkin.collisionWarning('BLG-00561', {
    found: true,
    groupUid: 'BLG-00561',
    groupName: 'Riverside Group',
    leaderUid: 'BLG-00770',
    leaderFirst: 'Samuel',
    leaderLast: 'Doe'
  });
  assert.equal(warning.groupUid, 'BLG-00561');
  assert.equal(warning.leaderUid, 'BLG-00770');
  assert.equal(warning.leaderName, 'Samuel Doe');
  assert.equal(checkin.collisionWarning('BLG-00770', {
    found: true,
    groupUid: 'BLG-00561',
    leaderUid: 'BLG-00770'
  }), null);
  const hint = checkin.collisionSwitchHint('BLG-00561', {
    found: true,
    groupUid: 'BLG-00561',
    groupName: 'Riverside Group',
    leaderUid: 'BLG-00770',
    leaderFirst: 'Samuel',
    leaderLast: 'Doe'
  }, listed.groups);
  assert.equal(hint.switchUid, 'BLG-00770');
  assert.match(hint.message, /Did you register Riverside Group\?/);
  assert.match(hint.message, /BLG-00770/);
  assert.equal(JSON.stringify(hint).includes('@'), false);
  assert.equal(checkin.collisionSwitchHint('BLG-00561', {
    found: true,
    groupUid: 'BLG-00561',
    groupName: 'Riverside Group',
    leaderUid: 'BLG-00770'
  }, [{ uid: 'BLG-00561', name: 'Riverside Group' }]), null);
});

test('check-in groups stay inside the same network as reports', function () {
  const viewer = { uid: 'BLG-90001', first: 'Hub', last: 'One' };
  const data = {
    success: true,
    role: 'Hub Pastor',
    directGroups: [{ uid: 'BLG-91001', name: 'Hub Own Group', city: 'Accra', country: 'Ghana' }],
    partnerPastors: [{
      uid: 'BLG-90002',
      firstName: 'Pastor',
      lastName: 'Alpha',
      groups: [{ uid: 'BLG-91002', name: 'Alpha Group', city: 'Accra', country: 'Ghana' }]
    }]
  };
  const fromCheckin = checkin.groupsForCheckin(data, viewer).groups.map(function (group) {
    return group.uid + ':' + group.leaderUid;
  }).sort();
  const fromReports = blg.groupsFromScope(blg.normalizeScopedHierarchy(data, viewer), viewer).map(function (group) {
    return group.uid + ':' + group.leaderUID;
  }).sort();
  assert.deepEqual(fromCheckin, fromReports);
  assert.equal(JSON.stringify(checkin.groupsForCheckin(data, viewer)).includes('@'), false);
});

test('public leader cards and stored drafts drop contact fields', function () {
  const card = checkin.publicLeader({
    uid: 'BLG-00561',
    first: 'Amina',
    last: 'Kollie',
    email: 'amina@example.com',
    phone: '555-0100',
    city: 'Buchanan',
    country: 'Liberia'
  });
  assert.equal(card.email, undefined);
  assert.equal(card.phone, undefined);
  assert.equal(JSON.stringify(card).includes('555-0100'), false);
  const storage = memoryStorage();
  checkin.saveDraft(storage, { leaderUid: 'BLG-00561', email: 'a@example.com', phone: '555', groupUid: 'BLG-00556' });
  const draft = checkin.loadDraft(storage);
  assert.equal(draft.groupUid, 'BLG-00556');
  assert.equal(JSON.stringify(draft).includes('example.com'), false);
  assert.equal(JSON.stringify(draft).includes('555'), false);
});

test('a late lookup cannot replace a newer one', function () {
  const guard = checkin.createLookupGuard();
  const first = guard.start('leader');
  const second = guard.start('leader');
  assert.equal(guard.isCurrent('leader', first), false);
  assert.equal(guard.isCurrent('leader', second), true);
  assert.equal(guard.isCurrent('group', first), false);
});

test('lookup failures are not reported as a missing id', function () {
  assert.equal(checkin.classifyTransport(200, null, null).kind, 'server');
  assert.equal(checkin.classifyTransport(500, { success: false }, null).kind, 'server');
  assert.equal(checkin.classifyTransport(0, null, { name: 'AbortError' }).kind, 'offline');
  assert.equal(checkin.classifyTransport(0, null, new TypeError('Failed to fetch')).kind, 'offline');
  const found = checkin.classifyTransport(200, { success: true, found: false }, null);
  assert.equal(found.kind, 'ok');
  assert.equal(checkin.lookupMessage(found.body, 'Leader BLG-00561').kind, 'not-found');
  assert.equal(checkin.lookupMessage({ found: true }).kind, 'found');
  assert.match(checkin.classifyTransport(200, null, null).message, /may be correct/i);
  assert.doesNotMatch(checkin.classifyTransport(0, null, { name: 'TypeError' }).message, /not in the registry/i);
});

test('fetch retries transport failures and does not retry a real not-found', async function () {
  let calls = 0;
  const result = await checkin.fetchJson('https://example.test/exec', { method: 'GET' }, {
    demo: false,
    timeoutMs: 1000,
    retries: 2,
    sleep: function () { return Promise.resolve(); },
    fetchImpl: function () {
      calls += 1;
      if (calls < 3) return Promise.resolve({ status: 503, text: function () { return Promise.resolve('nope'); } });
      return Promise.resolve({ status: 200, text: function () { return Promise.resolve('{"success":true,"found":true}'); } });
    }
  });
  assert.equal(calls, 3);
  assert.equal(result.kind, 'ok');
  assert.equal(result.body.found, true);

  let lookups = 0;
  const missing = await checkin.fetchJson('https://example.test/exec', { method: 'GET' }, {
    demo: false,
    retries: 2,
    sleep: function () { return Promise.resolve(); },
    fetchImpl: function () {
      lookups += 1;
      return Promise.resolve({ status: 200, text: function () { return Promise.resolve('{"success":true,"found":false}'); } });
    }
  });
  assert.equal(lookups, 1);
  assert.equal(checkin.lookupMessage(missing.body).kind, 'not-found');
});

test('a hung request times out as no connection', async function () {
  const result = await checkin.fetchJson('https://example.test/exec', { method: 'POST' }, {
    demo: false,
    timeoutMs: 30,
    retries: 0,
    fetchImpl: function (url, opts) {
      return new Promise(function (resolve, reject) {
        const fail = function () {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        };
        if (opts && opts.signal) opts.signal.addEventListener('abort', fail);
      });
    }
  });
  assert.equal(result.kind, 'offline');
  assert.equal(checkin.interpretCheckinResult(result).state, 'queued');
});

test('meeting date cannot be after today and is sent with the ISO week', function () {
  assert.equal(checkin.validateMeetingDate('2026-12-09', '2026-12-09'), '');
  assert.match(checkin.validateMeetingDate('2026-12-10', '2026-12-09'), /after today/);
  assert.match(checkin.validateMeetingDate('', '2026-12-09'), /date/);
  const payload = checkin.buildCheckinPayload({
    groupUid: 'GRP-00556',
    leaderUid: 'BLG-00561',
    met: 'YES',
    count: '8',
    date: '2026-12-06',
    clientRequestId: 'ci-test-1',
    email: 'hidden@example.com',
    phone: '555-0199'
  });
  assert.equal(payload.uid, 'BLG-00556');
  assert.equal(payload.meetingDate, '2026-12-06');
  assert.equal(payload.date, '2026-12-06');
  assert.equal(payload.week, '2026-W49');
  assert.equal(payload.leaderUid, 'BLG-00561');
  assert.equal(payload.clientRequestId, 'ci-test-1');
  assert.equal(payload.email, undefined);
  assert.equal(payload.phone, undefined);
  const rejected = checkin.interpretCheckinResult({ kind: 'ok', body: { success: true } });
  assert.equal(rejected.state, 'saved');
  assert.equal(checkin.interpretCheckinResult({ kind: 'ok', body: { success: false, error: 'Unknown type: batchCheckin' } }).state, 'unsupported');
});

test('the offline queue keeps one copy of each client request id', function () {
  const storage = memoryStorage();
  let queue = checkin.enqueueCheckin([], {
    groupUid: 'BLG-00556',
    leaderUid: 'BLG-00561',
    met: 'YES',
    count: 4,
    meetingDate: '2026-12-06',
    clientRequestId: 'ci-same'
  });
  queue = checkin.enqueueCheckin(queue, {
    groupUid: 'BLG-00556',
    leaderUid: 'BLG-00561',
    met: 'YES',
    count: 9,
    meetingDate: '2026-12-06',
    clientRequestId: 'ci-same'
  });
  queue = checkin.enqueueCheckin(queue, {
    groupUid: 'BLG-00810',
    leaderUid: 'BLG-00561',
    met: 'NO',
    meetingDate: '2026-12-06',
    clientRequestId: 'ci-other'
  });
  assert.equal(queue.length, 2);
  assert.equal(queue[0].count, 9);
  assert.equal(queue[0].week, '2026-W49');
  checkin.saveQueue(storage, queue);
  assert.equal(checkin.loadQueue(storage).length, 2);
});

test('same-week meetings stay on separate rows unless the meeting date matches', function () {
  const script = require('../apps-script-checkins.js');
  assert.equal(script.isoWeekKey_('2026-12-06'), checkin.isoWeekKey('2026-12-06'));
  assert.equal(script.canonicalUid_('GRP-00561'), 'BLG-00561');
  const headers = ['Group UID', 'Attendee Count', 'Meeting Date', 'Week', 'Submitted At'];
  const rows = [
    ['BLG-00556', 6, '2026-12-01', '2026-W49', ''],
    ['BLG-00556', 4, '2026-12-04', '2026-W49', '']
  ];
  const first = script.planCheckinWrites_(headers, rows, [{
    groupUid: 'BLG-00556',
    meetingDate: '2026-12-06',
    week: '2026-W49',
    count: 11,
    clientRequestId: 'ci-sunday',
    met: 'YES',
    submittedAt: 'now'
  }]);
  assert.equal(first.results[0].action, 'append');
  assert.equal(first.rows.length, 3);
  assert.equal(first.rows[0][2], '2026-12-01');
  assert.equal(first.rows[2][2], '2026-12-06');
  assert.equal(first.rows[2][1], 11);
  assert.equal(first.headers[5], 'Client Request ID');

  const corrected = script.planCheckinWrites_(first.headers, first.rows, [{
    groupUid: 'BLG-00556',
    meetingDate: '2026-12-06',
    week: '2026-W49',
    count: 12,
    clientRequestId: 'ci-sunday-fix',
    met: 'YES',
    submittedAt: 'later'
  }]);
  assert.equal(corrected.results[0].action, 'update');
  assert.equal(corrected.rows.length, 3);
  assert.equal(corrected.rows[2][1], 12);
  assert.equal(corrected.rows[0][1], 6);

  const retry = script.planCheckinWrites_(corrected.headers, corrected.rows, [{
    groupUid: 'BLG-00556',
    meetingDate: '2026-12-08',
    week: '2026-W50',
    count: 1,
    clientRequestId: 'ci-sunday-fix',
    met: 'YES',
    submittedAt: 'retry'
  }]);
  assert.equal(retry.results[0].action, 'duplicate');
  assert.equal(retry.rows.length, 3);
  assert.equal(retry.rows.some(function (row) { return row[2] === '2026-12-08'; }), false);
});

test('server group list does not include another leader\'s colliding group or contact fields', function () {
  const context = {
    console: console,
    SpreadsheetApp: {},
    Utilities: { formatDate: function () { return ''; } },
    Session: { getScriptTimeZone: function () { return 'UTC'; } },
    LockService: {}
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, 'apps-script-additions.js'), 'utf8'), context, { filename: 'apps-script-additions.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'apps-script-checkins.js'), 'utf8'), context, { filename: 'apps-script-checkins.js' });
  const leaders = [
    { uid: 'BLG-00561', first: 'Amina', last: 'Kollie', role: 'Partner Pastor', reportsTo: 'BLG-00010', email: 'amina@example.com', phone: '555-0101' },
    { uid: 'BLG-00770', first: 'Samuel', last: 'Doe', role: 'Partner Pastor', reportsTo: 'BLG-00010', email: 'sam@example.com', phone: '555-0102' }
  ];
  const groups = [
    { uid: 'BLG-00556', leaderUid: 'BLG-00561', name: 'Morning Listeners', city: 'Buchanan', country: 'Liberia', active: 'YES', phone: '555-0199' },
    { uid: 'BLG-00561', leaderUid: 'BLG-00770', name: 'Riverside Group', city: 'Owensgrove', country: 'Liberia', active: 'YES', phone: '555-0188' }
  ];
  const presented = JSON.parse(JSON.stringify(context.presentLeaderGroups_('BLG-00561', leaders, groups)));
  assert.equal(presented.success, true);
  assert.deepEqual(presented.groups.map(function (group) { return group.uid; }), ['BLG-00556']);
  assert.equal(presented.groups[0].leaderName, 'Amina Kollie');
  const blob = JSON.stringify(presented);
  assert.equal(blob.includes('amina@example.com'), false);
  assert.equal(blob.includes('555-0101'), false);
  assert.equal(blob.includes('555-0188'), false);
  assert.equal(blob.includes('Riverside Group'), false);
});

test('portal pages share the ISO week helper, list Sierra Leone, and retire the old apps-script pages', function () {
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const hub = fs.readFileSync(path.join(root, 'hub-portal.html'), 'utf8');
  const oldPortal = fs.readFileSync(path.join(root, 'BLG_Portal.html'), 'utf8');
  const oldLeader = fs.readFileSync(path.join(root, 'BLG_Leader_Portal.html'), 'utf8');
  assert.match(index, /blg-checkin\.js/);
  assert.match(hub, /blg-checkin\.js/);
  assert.doesNotMatch(index, /function getWeekKey/);
  assert.doesNotMatch(hub, /function getWeekKey/);
  assert.match(index, /isoWeekKey/);
  assert.match(hub, /isoWeekKey/);
  assert.match(index, /Sierra Leone/);
  assert.match(index, /Kailahun/);
  assert.match(index, /Kenema/);
  assert.match(index, /'Bo'/);
  assert.match(index, /data-cap-today/);
  assert.match(hub, /data-cap-today/);
  assert.match(index, /Your leader number/);
  assert.match(index, /Use this leader number for weekly check-in/);
  assert.doesNotMatch(oldPortal, /script\.google\.com/);
  assert.doesNotMatch(oldLeader, /script\.google\.com/);
  assert.match(oldPortal, /index\.html/);
  assert.match(oldLeader, /hub-portal\.html/);
  assert.match(fs.readFileSync(path.join(root, 'apps-script-checkins.js'), 'utf8'), /do not still upsert by week/i);
});
