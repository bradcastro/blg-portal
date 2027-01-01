/*
 * Shared check-in rules for the BLG portal pages.
 *
 * Leader numbers and group numbers are both stored as BLG-#####. They are
 * separate sequences, so the same digits can belong to two different people.
 * Screens show a leader number as BLG-##### and a group number as GRP-#####.
 * The spreadsheet value is never rewritten.
 *
 * Week labels are ISO 8601 (Monday-start). The hub page used to parse a
 * YYYY-MM-DD value as UTC and count Sunday-start weeks, so a Sunday meeting
 * was labeled the following week. Both pages call isoWeekKey().
 *
 * Check-ins are keyed by group + meeting date. The week label is only a
 * label. Retries send the same clientRequestId.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.BLGCheckin = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  var QUEUE_KEY = 'blg-checkin-queue-v1';
  var DRAFT_KEY = 'blg-checkin-draft-v1';

  var COUNTRIES = [
    'United States', 'Canada', 'Australia', 'United Kingdom', 'Nigeria', 'Kenya',
    'South Africa', 'Ghana', 'Uganda', 'Tanzania', 'Rwanda', 'Ethiopia', 'Zimbabwe',
    'Liberia', 'Sierra Leone', 'Philippines', 'India', 'Brazil', 'Mexico', 'Colombia',
    'Germany', 'France', 'Netherlands', 'South Korea', 'Indonesia', 'Malaysia',
    'Singapore', 'New Zealand', 'Jamaica', 'Trinidad and Tobago', 'Other'
  ];

  // Kenema, Bo, and Kailahun are districts. Buedu is a town in Kailahun;
  // the city field holds the town.
  var SIERRA_LEONE_DISTRICTS = [
    'Bo', 'Bombali', 'Bonthe', 'Falaba', 'Kailahun', 'Kambia', 'Karene', 'Kenema',
    'Koinadugu', 'Kono', 'Moyamba', 'Port Loko', 'Pujehun', 'Tonkolili',
    'Western Area Rural', 'Western Area Urban'
  ];

  function trim(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  function pad(value) {
    var text = String(value);
    return text.length < 2 ? '0' + text : text;
  }

  function canonicalUid(value) {
    var text = trim(value).toUpperCase();
    var match = /^(?:BLG|GRP)-(\d{1,6})$/.exec(text);
    if (!match) return text;
    var digits = match[1];
    while (digits.length < 5) digits = '0' + digits;
    return 'BLG-' + digits;
  }

  function leaderLabel(value) {
    return canonicalUid(value);
  }

  function groupLabel(value) {
    var id = canonicalUid(value);
    var match = /^BLG-(\d{5})$/.exec(id);
    return match ? 'GRP-' + match[1] : id;
  }

  function meetingIso(value) {
    if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
      return value.getFullYear() + '-' + pad(value.getMonth() + 1) + '-' + pad(value.getDate());
    }
    var match = /^(\d{4}-\d{2}-\d{2})/.exec(trim(value));
    if (!match) return '';
    var parts = match[1].split('-');
    var year = +parts[0];
    var month = +parts[1];
    var day = +parts[2];
    var date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return '';
    return match[1];
  }

  function localToday(now) {
    return meetingIso(now || new Date());
  }

  // ISO week: Monday is day 1, and the week belongs to the year of its Thursday.
  function isoWeekParts(value) {
    var iso = meetingIso(value);
    if (!iso) return null;
    var parts = iso.split('-');
    var date = new Date(Date.UTC(+parts[0], +parts[1] - 1, +parts[2]));
    var dayNum = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - dayNum);
    var isoYear = date.getUTCFullYear();
    var yearStart = new Date(Date.UTC(isoYear, 0, 1));
    var week = Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
    return { year: isoYear, week: week };
  }

  function isoWeekKey(value) {
    var parts = isoWeekParts(value);
    if (!parts) return '';
    return parts.year + '-W' + pad(parts.week);
  }

  function isoWeekBounds(value) {
    var iso = meetingIso(value);
    if (!iso) return null;
    var parts = iso.split('-');
    var date = new Date(Date.UTC(+parts[0], +parts[1] - 1, +parts[2]));
    var dayNum = date.getUTCDay() || 7;
    var monday = new Date(date);
    monday.setUTCDate(date.getUTCDate() - (dayNum - 1));
    var sunday = new Date(monday);
    sunday.setUTCDate(monday.getUTCDate() + 6);
    function stamp(d) {
      return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
    }
    return { start: stamp(monday), end: stamp(sunday) };
  }

  function weekRangeLabel(value) {
    var bounds = isoWeekBounds(value || localToday());
    if (!bounds) return '';
    function pretty(iso) {
      var parts = iso.split('-');
      var date = new Date(Date.UTC(+parts[0], +parts[1] - 1, +parts[2]));
      var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return months[date.getUTCMonth()] + ' ' + date.getUTCDate();
    }
    return pretty(bounds.start) + ' – ' + pretty(bounds.end) + ', ' + bounds.end.slice(0, 4);
  }

  function validateMeetingDate(value, today) {
    var iso = meetingIso(value);
    if (!iso) return 'Choose the meeting date.';
    var cap = meetingIso(today || new Date());
    if (cap && iso > cap) return 'The meeting date cannot be after today.';
    return '';
  }

  function createRequestId(now, rand) {
    var time = (now || new Date()).getTime().toString(36);
    var noise = rand == null ? Math.random().toString(36).slice(2, 10) : String(rand);
    return 'ci-' + time + '-' + noise;
  }

  function createLookupGuard() {
    var tokens = {};
    return {
      start: function (key) {
        var name = String(key || 'lookup');
        tokens[name] = (tokens[name] || 0) + 1;
        return tokens[name];
      },
      isCurrent: function (key, token) {
        return tokens[String(key || 'lookup')] === token;
      }
    };
  }

  function classifyTransport(status, body, networkError) {
    if (networkError) {
      var aborted = networkError.name === 'AbortError';
      return {
        kind: 'offline',
        message: aborted
          ? 'The registry took too long. Your answers are saved on this phone.'
          : 'No connection. Your answers are saved on this phone.'
      };
    }
    if (body == null || status >= 500 || status === 0) {
      return {
        kind: 'server',
        status: status || 0,
        message: 'The registry had a problem. Your number may be correct. Wait and try again.'
      };
    }
    return { kind: 'ok', status: status, body: body };
  }

  function lookupMessage(body, idLabel) {
    if (body && body.found === true) return { kind: 'found', message: '' };
    if (body && body.found === false) {
      return {
        kind: 'not-found',
        message: (idLabel || 'That number') + ' is not in the registry. Check the digits and try again.'
      };
    }
    return {
      kind: 'server',
      message: 'The registry had a problem. Your number may be correct. Wait and try again.'
    };
  }

  function interpretCheckinResult(result) {
    if (!result || result.kind === 'offline') {
      return { state: 'queued', message: 'Saved on this phone. It will send when you have a connection.' };
    }
    if (result.kind === 'server') {
      return { state: 'queued', message: 'Not confirmed yet. Saved on this phone and will send again. Do not enter this meeting a second time.' };
    }
    var body = result.body || {};
    var errorText = String(body.error || body.message || '');
    if (result.kind === 'ok' && /unknown type/i.test(errorText)) {
      return { state: 'unsupported', message: errorText };
    }
    if (result.kind === 'ok' && body.success) {
      return { state: 'saved', duplicate: !!body.duplicate, body: body, message: '' };
    }
    return {
      state: 'rejected',
      message: errorText || 'The registry did not accept this check-in.'
    };
  }

  function fetchJson(url, options, settings) {
    var config = settings || {};
    if (config.demo || (config.demo == null && demoFromLocation())) {
      return Promise.resolve(demoResult(url, options));
    }
    var timeoutMs = config.timeoutMs == null ? 20000 : config.timeoutMs;
    var retries = config.retries == null ? 2 : config.retries;
    var fetchImpl = config.fetchImpl || (typeof fetch === 'function' ? fetch : null);
    var sleep = config.sleep || function (ms) {
      return new Promise(function (resolve) { setTimeout(resolve, ms); });
    };
    if (!fetchImpl) {
      return Promise.resolve(classifyTransport(0, null, new TypeError('fetch is not available')));
    }
    var attempt = 0;
    function once() {
      return new Promise(function (resolve) {
        var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        var settled = false;
        var timer = setTimeout(function () {
          if (settled) return;
          if (ctrl) ctrl.abort();
          else {
            settled = true;
            resolve(classifyTransport(0, null, { name: 'AbortError' }));
          }
        }, timeoutMs);
        var opts = {};
        var source = options || {};
        Object.keys(source).forEach(function (key) { opts[key] = source[key]; });
        if (ctrl) opts.signal = ctrl.signal;
        if (!opts.cache) opts.cache = 'no-store';
        fetchImpl(url, opts).then(function (res) {
          if (settled) return null;
          return res.text().then(function (text) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            var body = null;
            try { body = JSON.parse(text); } catch (e) { body = null; }
            resolve(classifyTransport(res.status, body, null));
          });
        }, function (err) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(classifyTransport(0, null, err || { name: 'TypeError' }));
        });
      });
    }
    function loop() {
      return once().then(function (result) {
        var retryable = result.kind === 'offline' || result.kind === 'server';
        if (retryable && attempt < retries) {
          attempt += 1;
          return sleep(400 * attempt).then(loop);
        }
        return result;
      });
    }
    return loop();
  }

  function buildCheckinPayload(input) {
    var source = input || {};
    var date = meetingIso(source.meetingDate || source.date);
    var groupUid = canonicalUid(source.groupUid || source.uid);
    var met = source.met === 'YES' || source.met === 'NO' ? source.met : '';
    return {
      type: 'checkin',
      uid: groupUid,
      groupUid: groupUid,
      leaderUid: canonicalUid(source.leaderUid),
      met: met,
      count: met === 'NO' ? 0 : finiteCount(source.count),
      date: date,
      meetingDate: date,
      week: isoWeekKey(date),
      clientRequestId: trim(source.clientRequestId),
      newPeople: source.newPeople === 'YES' ? 'YES' : 'NO',
      newPeopleCount: source.newPeople === 'YES' ? finiteCount(source.newPeopleCount) : 0,
      decision: source.decision === 'YES' ? 'YES' : 'NO',
      decisionNotes: source.decision === 'YES' ? trim(source.decisionNotes) : '',
      testimony: source.testimony === 'YES' ? 'YES' : 'NO',
      testimonyNotes: source.testimony === 'YES' ? trim(source.testimonyNotes) : '',
      multiplied: source.multiplied === 'YES' ? 'YES' : 'NO',
      newLeaderName: source.multiplied === 'YES' ? trim(source.newLeaderName) : ''
    };
  }

  function finiteCount(value) {
    var number = parseInt(value, 10);
    return isFinite(number) && number > 0 ? number : 0;
  }

  function buildBatchPayload(leaderUid, items) {
    return {
      type: 'batchCheckin',
      leaderUid: canonicalUid(leaderUid),
      clientRequestId: createRequestId(),
      items: (items || []).map(buildCheckinPayload)
    };
  }

  function stripContact(value) {
    if (!value || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(stripContact);
    var out = {};
    Object.keys(value).forEach(function (key) {
      if (/email|phone/i.test(key)) return;
      var child = value[key];
      out[key] = child && typeof child === 'object' ? stripContact(child) : child;
    });
    return out;
  }

  function publicLeader(data) {
    var source = data || {};
    return {
      uid: canonicalUid(source.uid),
      first: trim(source.first || source.firstName),
      last: trim(source.last || source.lastName),
      city: trim(source.city),
      country: trim(source.country),
      role: trim(source.role),
      reportsTo: canonicalUid(source.reportsTo || '')
    };
  }

  function groupsForCheckin(data, viewer) {
    if (!data || typeof data !== 'object') return { ok: false, message: 'Your groups could not be loaded.', groups: [] };
    if (data.success === false) {
      return { ok: false, message: data.message || data.error || 'Your groups could not be loaded.', groups: [] };
    }
    if (Array.isArray(data.hubPastors) || Array.isArray(data.unassigned)) {
      return { ok: false, message: 'The group list included other leaders and was not shown.', groups: [] };
    }
    if (Array.isArray(data.groups) && data.groups.length && data.groups[0].leaderUid && !data.partnerPastors && !data.directGroups) {
      return { ok: true, message: '', groups: data.groups.map(copyGroup) };
    }
    var viewerUid = canonicalUid(viewer && viewer.uid);
    var selfName = trim(((viewer && viewer.first) || '') + ' ' + ((viewer && viewer.last) || ''));
    var groups = [];
    var seen = {};
    function add(group, leaderUid, leaderName) {
      var uid = canonicalUid(group && group.uid);
      if (!uid || seen[uid]) return;
      seen[uid] = true;
      groups.push({
        uid: uid,
        name: trim(group.name),
        city: trim(group.city),
        country: trim(group.country),
        leaderUid: canonicalUid(leaderUid),
        leaderName: trim(leaderName),
        checkinsThisWeek: finiteCount(group.checkinsThisWeek) || Number(group.checkinsThisWeek) || 0
      });
    }
    (data.directGroups || []).forEach(function (group) { add(group, group.leaderUid || viewerUid, group.leaderName || selfName); });
    (data.groups || []).forEach(function (group) {
      add(group, group.leaderUid || viewerUid, group.leaderName || selfName);
    });
    (data.partnerPastors || []).forEach(function (pastor) {
      var pastorUid = canonicalUid(pastor && pastor.uid);
      if (!pastorUid) return;
      var pastorName = trim((pastor.firstName || pastor.first || '') + ' ' + (pastor.lastName || pastor.last || ''));
      (pastor.groups || []).forEach(function (group) {
        if (pastorUid === viewerUid) add(group, group.leaderUid || viewerUid, group.leaderName || selfName);
        else add(group, group.leaderUid || pastorUid, group.leaderName || pastorName);
      });
    });
    return { ok: true, message: '', groups: groups };
  }

  function copyGroup(group) {
    return {
      uid: canonicalUid(group.uid),
      name: trim(group.name),
      city: trim(group.city),
      country: trim(group.country),
      leaderUid: canonicalUid(group.leaderUid || group.leaderUID),
      leaderName: trim(group.leaderName),
      checkinsThisWeek: Number(group.checkinsThisWeek) || 0
    };
  }

  function groupIsSelectable(groups, groupUid) {
    var id = canonicalUid(groupUid);
    return (groups || []).some(function (group) { return canonicalUid(group.uid) === id; });
  }

  function collisionWarning(leaderUid, groupLookup) {
    if (!groupLookup || groupLookup.found !== true) return null;
    var groupLeader = canonicalUid(groupLookup.leaderUid);
    if (!groupLeader || groupLeader === canonicalUid(leaderUid)) return null;
    return {
      groupUid: canonicalUid(groupLookup.groupUid || groupLookup.uid),
      groupName: trim(groupLookup.groupName || groupLookup.name),
      leaderUid: groupLeader,
      leaderName: trim((groupLookup.leaderFirst || '') + ' ' + (groupLookup.leaderLast || '')) || trim(groupLookup.leaderName)
    };
  }

  // When someone types a group’s digits as a leader number, the colliding
  // group is led by a different person. Offer that group’s leader number.
  function collisionSwitchHint(leaderUid, groupLookup, selectableGroups) {
    var warning = collisionWarning(leaderUid, groupLookup);
    if (!warning) return null;
    if (groupIsSelectable(selectableGroups, warning.groupUid)) return null;
    var groupName = warning.groupName || groupLabel(warning.groupUid);
    var switchUid = leaderLabel(warning.leaderUid);
    return {
      groupUid: warning.groupUid,
      groupName: groupName,
      leaderUid: warning.leaderUid,
      leaderName: warning.leaderName,
      switchUid: switchUid,
      message: 'Did you register ' + groupName + '? Your leader number is ' + switchUid + '. Use that number instead.'
    };
  }

  function readJson(storage, key) {
    try {
      var parsed = JSON.parse(storage.getItem(key) || 'null');
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function writeJson(storage, key, value) {
    try {
      storage.setItem(key, JSON.stringify(stripContact(value)));
      return true;
    } catch (e) {
      return false;
    }
  }

  function loadDraft(storage) {
    var draft = readJson(storage, DRAFT_KEY);
    return draft && typeof draft === 'object' ? stripContact(draft) : null;
  }

  function saveDraft(storage, draft) {
    if (!draft) return clearDraft(storage);
    return writeJson(storage, DRAFT_KEY, draft);
  }

  function clearDraft(storage) {
    try { storage.removeItem(DRAFT_KEY); } catch (e) { return false; }
    return true;
  }

  function loadQueue(storage) {
    var list = readJson(storage, QUEUE_KEY);
    return Array.isArray(list) ? list.map(stripContact) : [];
  }

  function saveQueue(storage, list) {
    return writeJson(storage, QUEUE_KEY, list || []);
  }

  function enqueueCheckin(queue, item) {
    var list = (queue || []).slice();
    var payload = buildCheckinPayload(item);
    if (!payload.clientRequestId) payload.clientRequestId = createRequestId();
    var replaced = false;
    for (var i = 0; i < list.length; i++) {
      if (list[i].clientRequestId && list[i].clientRequestId === payload.clientRequestId) {
        list[i] = payload;
        replaced = true;
      }
    }
    if (!replaced) list.push(payload);
    return list;
  }

  function regionsFor(country) {
    if (country === 'Sierra Leone') return { label: 'District *', options: SIERRA_LEONE_DISTRICTS.slice() };
    return null;
  }

  function demoFromLocation() {
    try {
      return typeof location !== 'undefined' && /(^|[?&])demo=1(&|$)/.test(location.search || '');
    } catch (e) {
      return false;
    }
  }

function demoResult(url, options) {
  var type = '';
  var body = {};
  try {
    var query = String(url || '').split('?')[1] || '';
    query.split('&').forEach(function (part) {
      var bits = part.split('=');
      var key = decodeURIComponent(bits[0] || '');
      if (!key) return;
      body[key] = decodeURIComponent(bits.slice(1).join('=') || '');
      if (key === 'type') type = body[key];
    });
  } catch (e) { type = ''; }
  if (options && options.body) {
    try {
      var parsed = JSON.parse(options.body);
      Object.keys(parsed).forEach(function (key) { body[key] = parsed[key]; });
      type = parsed.type || type;
    } catch (e2) { /* keep the query */ }
  }
  return { kind: 'ok', status: 200, body: demoBody(type, body) };
}

  function demoBody(type, body) {
    var leaders = {
      'BLG-00561': {
        success: true, found: true, uid: 'BLG-00561', first: 'Amina', last: 'Kollie',
        country: 'Liberia', city: 'Buchanan', role: 'Hub Pastor', reportsTo: ''
      },
      'BLG-00770': {
        success: true, found: true, uid: 'BLG-00770', first: 'Samuel', last: 'Doe',
        country: 'Liberia', city: 'Owensgrove', role: 'Partner Pastor', reportsTo: 'BLG-00561'
      },
      'BLG-00901': {
        success: true, found: true, uid: 'BLG-00901', first: 'Practice', last: 'Leader',
        country: 'Liberia', city: 'Buchanan', role: 'Partner Pastor', reportsTo: ''
      }
    };
    var own = [
      { uid: 'BLG-00556', name: 'Morning Listeners', city: 'Buchanan', country: 'Liberia', checkinsThisWeek: 0 },
      { uid: 'BLG-00810', name: 'Market Road', city: 'Buchanan', country: 'Liberia', checkinsThisWeek: 1 },
      { uid: 'BLG-00811', name: 'School Yard', city: 'Buchanan', country: 'Liberia', checkinsThisWeek: 0 },
      { uid: 'BLG-00812', name: 'River Chapel', city: 'Buchanan', country: 'Liberia', checkinsThisWeek: 0 }
    ];
    var groups = {
      'BLG-00561': {
        success: true, found: true, groupUid: 'BLG-00561', groupName: 'Riverside Group',
        leaderUid: 'BLG-00770', leaderFirst: 'Samuel', leaderLast: 'Doe',
        country: 'Liberia', city: 'Owensgrove'
      },
      'BLG-00556': {
        success: true, found: true, groupUid: 'BLG-00556', groupName: 'Morning Listeners',
        leaderUid: 'BLG-00561', leaderFirst: 'Amina', leaderLast: 'Kollie',
        country: 'Liberia', city: 'Buchanan'
      },
      'BLG-00902': {
        success: true, found: true, groupUid: 'BLG-00902', groupName: 'Practice First Group',
        leaderUid: 'BLG-00901', leaderFirst: 'Practice', leaderLast: 'Leader',
        country: 'Liberia', city: 'Buchanan'
      },
      'BLG-00903': {
        success: true, found: true, groupUid: 'BLG-00903', groupName: 'Practice Second Group',
        leaderUid: 'BLG-00901', leaderFirst: 'Practice', leaderLast: 'Leader',
        country: 'Liberia', city: 'Buchanan'
      }
    };
    var requested = canonicalUid(body.uid || body.leaderUid || '');
    if (type === 'lookupLeader') {
      if (requested === 'BLG-00000') return { success: true, found: false };
      return leaders[requested] || leaders['BLG-00561'];
    }
    if (type === 'lookupGroup') {
      return groups[requested] || { success: true, found: false };
    }
    if (type === 'getHierarchy' || type === 'getLeaderGroups') {
      if (requested === 'BLG-00770') {
        return {
          success: true,
          role: 'Partner Pastor',
          groups: [{ uid: 'BLG-00561', name: 'Riverside Group', city: 'Owensgrove', country: 'Liberia', leaderUid: 'BLG-00770', leaderName: 'Samuel Doe' }]
        };
      }
      if (requested === 'BLG-00901') {
        return {
          success: true,
          role: 'Partner Pastor',
          groups: [{ uid: 'BLG-00902', name: 'Practice First Group', city: 'Buchanan', country: 'Liberia', leaderUid: 'BLG-00901', leaderName: 'Practice Leader' }]
        };
      }
      return {
        success: true,
        role: 'Hub Pastor',
        directGroups: own,
        partnerPastors: [{
          uid: 'BLG-00770',
          firstName: 'Samuel',
          lastName: 'Doe',
          city: 'Owensgrove',
          country: 'Liberia',
          groups: [{ uid: 'BLG-00820', name: 'Palm Grove', city: 'Owensgrove', country: 'Liberia', checkinsThisWeek: 0 }]
        }]
      };
    }
    if (type === 'registration') {
      return { success: true, leaderUid: 'BLG-00901', groupUid: 'BLG-00902', uid: 'BLG-00901' };
    }
    if (type === 'addGroup') {
      var addLeader = canonicalUid(body.leaderUid || '');
      if (!leaders[addLeader]) return { success: false, error: 'LEADER_NOT_FOUND' };
      if (!trim(body.groupName)) return { success: false, error: 'GROUP_NAME_REQUIRED' };
      return { success: true, groupUid: 'BLG-00903', leaderUid: addLeader };
    }
    if (type === 'checkin') return { success: true, duplicate: false };
    if (type === 'batchCheckin') {
      return {
        success: true,
        batch: true,
        results: (body.items || []).map(function (item) {
          return { success: true, groupUid: item.uid || item.groupUid, duplicate: false };
        })
      };
    }
    return { success: false, error: 'Unknown type: ' + type };
  }

  return {
    COUNTRIES: COUNTRIES,
    SIERRA_LEONE_DISTRICTS: SIERRA_LEONE_DISTRICTS,
    QUEUE_KEY: QUEUE_KEY,
    DRAFT_KEY: DRAFT_KEY,
    canonicalUid: canonicalUid,
    leaderLabel: leaderLabel,
    groupLabel: groupLabel,
    meetingIso: meetingIso,
    localToday: localToday,
    isoWeekKey: isoWeekKey,
    isoWeekBounds: isoWeekBounds,
    weekRangeLabel: weekRangeLabel,
    validateMeetingDate: validateMeetingDate,
    createRequestId: createRequestId,
    createLookupGuard: createLookupGuard,
    classifyTransport: classifyTransport,
    lookupMessage: lookupMessage,
    interpretCheckinResult: interpretCheckinResult,
    fetchJson: fetchJson,
    buildCheckinPayload: buildCheckinPayload,
    buildBatchPayload: buildBatchPayload,
    stripContact: stripContact,
    publicLeader: publicLeader,
    groupsForCheckin: groupsForCheckin,
    groupIsSelectable: groupIsSelectable,
    collisionWarning: collisionWarning,
    collisionSwitchHint: collisionSwitchHint,
    loadDraft: loadDraft,
    saveDraft: saveDraft,
    clearDraft: clearDraft,
    loadQueue: loadQueue,
    saveQueue: saveQueue,
    enqueueCheckin: enqueueCheckin,
    regionsFor: regionsFor,
    demoFromLocation: demoFromLocation
  };
});
