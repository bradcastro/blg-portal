const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const checkin = require('../blg-checkin.js');

const root = path.join(__dirname, '..');

test('practice registration and add-group replies stay on demo ids', async function () {
  const registered = await checkin.fetchJson('https://example.test/exec', {
    method: 'POST',
    body: JSON.stringify({ type: 'registration', first: 'Practice', last: 'Leader' })
  }, { demo: true });
  assert.equal(registered.body.success, true);
  assert.equal(registered.body.leaderUid, 'BLG-00901');
  assert.equal(registered.body.groupUid, 'BLG-00902');
  assert.equal(checkin.leaderLabel(registered.body.leaderUid), 'BLG-00901');
  assert.equal(checkin.groupLabel(registered.body.groupUid), 'GRP-00902');

  const created = await checkin.fetchJson('https://example.test/exec', {
    method: 'POST',
    body: JSON.stringify({ type: 'addGroup', leaderUid: 'BLG-00901', groupName: 'Practice Second Group', country: 'Liberia', city: 'Buchanan' })
  }, { demo: true });
  assert.equal(created.body.success, true);
  assert.equal(created.body.groupUid, 'BLG-00903');

  const missing = await checkin.fetchJson('https://example.test/exec', {
    method: 'POST',
    body: JSON.stringify({ type: 'addGroup', leaderUid: 'BLG-00000', groupName: 'Nope' })
  }, { demo: true });
  assert.equal(missing.body.success, false);
  assert.equal(missing.body.error, 'LEADER_NOT_FOUND');
});

test('demo check-in can switch from a colliding group number to the real leader', async function () {
  const wrongLeader = await checkin.fetchJson('https://example.test/exec?type=lookupLeader&uid=BLG-00561', { method: 'GET' }, { demo: true });
  const collidingGroup = await checkin.fetchJson('https://example.test/exec?type=lookupGroup&uid=BLG-00561', { method: 'GET' }, { demo: true });
  const wrongGroups = await checkin.fetchJson('https://example.test/exec?type=getLeaderGroups&uid=BLG-00561', { method: 'GET' }, { demo: true });
  const listed = checkin.groupsForCheckin(wrongGroups.body, checkin.publicLeader(wrongLeader.body));
  const hint = checkin.collisionSwitchHint('BLG-00561', collidingGroup.body, listed.groups);
  assert.equal(hint.groupName, 'Riverside Group');
  assert.equal(hint.switchUid, 'BLG-00770');

  const rightLeader = await checkin.fetchJson('https://example.test/exec?type=lookupLeader&uid=BLG-00770', { method: 'GET' }, { demo: true });
  const rightGroups = await checkin.fetchJson('https://example.test/exec?type=getLeaderGroups&uid=BLG-00770', { method: 'GET' }, { demo: true });
  assert.equal(rightLeader.body.first, 'Samuel');
  assert.equal(checkin.groupsForCheckin(rightGroups.body, checkin.publicLeader(rightLeader.body)).groups[0].uid, 'BLG-00561');
  assert.equal(checkin.collisionSwitchHint('BLG-00770', collidingGroup.body, rightGroups.body.groups), null);
});

test('leader pages put the leader number first and keep add-group on the existing API', function () {
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const hub = fs.readFileSync(path.join(root, 'hub-portal.html'), 'utf8');
  assert.match(index, /id="reg-leader-uid"/);
  assert.match(index, /Use this leader number for weekly check-in/);
  assert.match(index, /Your first group/);
  assert.match(index, /goToWeeklyCheckin/);
  assert.match(index, /collisionSwitchHint/);
  assert.match(index, /Add another group/);
  assert.match(index, /type:'addGroup'|type: 'addGroup'/);
  assert.match(index, /id="tab-addgroup"/);
  assert.doesNotMatch(index, /Spreadsheet ID/);
  assert.doesNotMatch(hub, /Spreadsheet ID/);
  assert.doesNotMatch(index, /reg-group-sheet/);
  const scripts = [...index.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
  scripts.forEach(function (match) { new vm.Script(match[1]); });
});
