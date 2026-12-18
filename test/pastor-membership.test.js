const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.join(__dirname, '..');
test('hub dashboard shows overlapping supervision but reporting stays unique', () => {
  const ctx = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(root,'apps-script-additions.js'),'utf8'),ctx);
  ctx.leaders = [{uid:'BLG-00001',role:'Hub Pastor'}, {uid:'BLG-00002',role:'Partner Pastor',reportsTo:'BLG-00001'}, {uid:'BLG-00003',role:'Partner Pastor',reportsTo:'BLG-00001'}, {uid:'BLG-00004',role:'Partner Pastor'}];
  ctx.groups = [{uid:'BLG-00101',leaderUid:'BLG-00002',active:'YES'},{uid:'BLG-00102',leaderUid:'BLG-00004',active:'YES'},{uid:'BLG-00103',leaderUid:'BLG-00004',active:'YES'},{uid:'BLG-00104',leaderUid:'BLG-00004',active:'NO'}];
  ctx.links = [{supervisorUid:'BLG-00003',groupUid:'BLG-00101',status:'APPROVED'},{supervisorUid:'BLG-00003',groupUid:'BLG-00102',status:'APPROVED'},{supervisorUid:'BLG-00003',groupUid:'BLG-00103',status:'PENDING'},{supervisorUid:'BLG-00003',groupUid:'BLG-00104',status:'APPROVED'}];
  const run = s => JSON.parse(JSON.stringify(vm.runInContext(s, ctx)));
  const n = run("presentNetwork_('BLG-00001',leaders,groups,links,true)");
  assert.deepEqual(n.subordinates.map(p=>p.groups.map(g=>g.uid)), [['BLG-00101'],['BLG-00101','BLG-00102']]);
  assert.deepEqual(run("groupsAuthorizedForLeader_('BLG-00001',leaders,groups,links)").map(g=>g.uid),['BLG-00101','BLG-00102']);
  assert.equal(run("presentNetwork_('BLG-00001',leaders,groups,links)").subordinates[1].groups.length,1);
});
test('inline scripts parse, failed Hub assignment does not update local state', async () => {
  const html=fs.readFileSync(path.join(root,'hub-portal.html'),'utf8');
  for(const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))new vm.Script(match[1]);
  const start=html.indexOf('async function confirmAssignHP()');
  const fn=html.slice(start,html.indexOf('\n// ── Check-in',start));
  const mock=new Function('result',`let session={uid:'BLG-00436',reportsTo:'BLG-00001'},verifiedHP={uid:'BLG-00262'},localData={},saved=0; const button={disabled:false};const document={getElementById(){return button}};const apiPost=async()=>result;const saveLocal=()=>saved++;const closeModal=()=>{};const renderHPAssignSection=()=>{};const showToast=()=>{};const loadBatchGroups=async()=>{};${fn};return async()=>{await confirmAssignHP();return {session,saved}};`);
  const rejected=await mock({success:false,message:'Rejected'})();
  assert.equal(rejected.saved,0);assert.equal(rejected.session.reportsTo,'BLG-00001');
  const successful=await mock({success:true})();
  assert.equal(successful.saved,1);assert.equal(successful.session.reportsTo,'BLG-00262');
});
