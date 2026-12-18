const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.join(__dirname,'..');
const html = fs.readFileSync(path.join(root,'hub-portal.html'),'utf8');
const code = fs.readFileSync(path.join(root,'apps-script-additions.js'),'utf8');
const client = html.slice(html.indexOf('function deviceRecoveryCandidates('),html.indexOf('\nasync function removeGroup'));
const plain = x=>JSON.parse(JSON.stringify(x));
test('extracts own, nested, direct and role/hub IDs only; no self links or duplicate names/contact/attendance',()=>{
  const fn = new Function(client + ';return deviceRecoveryCandidates')();
  assert.deepEqual(fn('BLG-00001',{role:'Hub Pastor',reportsTo:'BLG-00001',groups:[{uid:'GRP-00021',name:'private',email:'private'},'BLG-00021'],directGroups:[{uid:'GRP-00022'}],partnerPastors:[{uid:'BLG-00002',groups:[{uid:'GRP-00021'}]},{uid:'BLG-00001',groups:['BLG-00023']}],checkins:[{count:12}]}),[
    {kind:'ROLE',subject:'BLG-00001',target:'Hub Pastor'},{kind:'GROUP',subject:'BLG-00001',target:'BLG-00021'}, {kind:'GROUP',subject:'BLG-00001',target:'BLG-00022'}, {kind:'HUB',subject:'BLG-00002',target:'BLG-00001'},{kind:'GROUP',subject:'BLG-00002',target:'BLG-00021'}
  ]);
  assert.deepEqual(fn('BLG-00001',{groups:null,partnerPastors:'bad'}),[]);
});
test('background recovery retries without deleting cache, splits batches, skips demo and signed-out sessions',async()=>{
 const make = new Function('demo',client.replace('async function syncSavedGroups()', 'async function syncSavedGroups()')+';return async function(){return await syncDeviceRecovery()}');
 const harness = new Function('demo','fail','data',`let session={uid:'BLG-00001'},recoverySession=null,localData=data,calls=[],status={style:{}},BLGCheckin={demoFromLocation:()=>demo};const document={getElementById:()=>status};const apiPost=async p=>{calls.push(p);if(fail&&calls.length===1)throw Error('offline');return {success:true,recoveryVersion:1,created:p.candidates.length}};${client};return async()=>{await syncDeviceRecovery();await syncDeviceRecovery();return {calls,status,localData}};`);
 const data={groups:Array.from({length:101},(_,i)=>({uid:'GRP-'+String(i+100).padStart(5,'0')}))};
 const failed=await harness(false,true,data)();
 assert.deepEqual(failed.calls.map(c=>c.candidates.length),[100,100,1]);assert.deepEqual(failed.localData,data);
 assert.equal((await harness(true,false,data)()).calls.length,0);
});
function backend(){
  const t={Leaders:[['UID','First Name','Last Name','Email','Phone','Country','State','City','Referral','Date','Groups','Network','Role','Reports To UID'],['BLG-00001','Hub','','','','','','','','','','','Hub Pastor',''],['BLG-00002','Partner','','','','','','','','','','','Partner Pastor',''],['BLG-00003','Owner','','','','','','','','','','','Partner Pastor','BLG-00001'],['BLG-00004','New','','','','','','','','','','','',''],['BLG-00005','Other Hub','','','','','','','','','','','Hub Pastor','']],Groups:[['Group UID','Leader UID','Group Name','Country','State','City','Created Date','Active','Original Owner UID'],['BLG-00021','BLG-00003','Other','','','','','YES','BLG-00003'],['BLG-00022','BLG-00002','Own','','','','','YES','BLG-00002'],['BLG-00023','BLG-00003','Inactive','','','','','NO','BLG-00003']],GroupAssignments:[['Supervisor UID','Group UID','Status','Requested At','Removal Requested At']],RecoveryRequests:[['Recovery Key','Reported By','Relationship','Subject UID','Target','Decision','Review Note','Received At','Processed At']],SyncLog:[['Sync Key','Leader UID','First Sync','Last Sync','Candidates','New Requests','Existing / Matching','Invalid']],Checkins:[['immutable'],['history']]};
  const sheet=(name)=>({getLastRow:()=>t[name].length,appendRow:r=>t[name].push(Array.from(r)),getRange:(r,c)=>({setValues:rows=>rows.forEach((row,i)=>{t[name][r+i-1] ||= [];row.forEach((v,j)=>t[name][r+i-1][c+j-1]=v)}),setValue:v=>{t[name][r-1][c-1]=v}})});
  const ctx=vm.createContext({LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},SpreadsheetApp:{flush(){}},Utilities:{formatDate:()=> '2026-12-17'},Session:{getScriptTimeZone:()=> 'UTC'},Logger:{log(){}}});
  vm.runInContext(code,ctx);ctx.readSheet_=name=>t[name]?{headers:t[name][0],rows:t[name].slice(1).map(r=>r.slice()),sheet:sheet(name)}:null;
  return {t,ctx,post:(uid,candidates)=>plain(ctx.handleGroupAssignmentRequest_({type:'requestGroupAssignment',recoveryVersion:1,supervisorUid:uid,candidates}))};
}
test('recovery only writes proposals, retries and cross-device submissions are deduplicated, known groups ignored',()=>{
  const {t,post}=backend(), before=JSON.stringify([t.Leaders,t.Groups,t.GroupAssignments,t.Checkins]);
  const list=[{kind:'GROUP',subject:'BLG-00002',target:'GRP-00021'},{kind:'GROUP',subject:'BLG-00002',target:'BLG-00022'},{kind:'HUB',subject:'BLG-00002',target:'BLG-00001'},{kind:'ROLE',subject:'BLG-00002',target:'Hub Pastor'}];
  assert.equal(post('BLG-00001',list).created,2);
  assert.equal(post('BLG-00001',list).existing,2);
  assert.equal(post('BLG-00002',list).existing,2);
  assert.equal(t.RecoveryRequests.length,4); // third is conflicting own-role request from second reporter
  assert.equal(t.SyncLog.length,3);
  assert.equal(JSON.stringify([t.Leaders,t.Groups,t.GroupAssignments,t.Checkins]),before);
});
test('admin approval applies missing links only; preserves existing ownership, attendance, role and hub conflicts',()=>{
  const {t,ctx,post}=backend();
  const original=JSON.stringify([t.Groups,t.Checkins]);
  post('BLG-00001',[{kind:'GROUP',subject:'BLG-00002',target:'BLG-00021'},{kind:'GROUP',subject:'BLG-00002',target:'BLG-00023'},{kind:'HUB',subject:'BLG-00002',target:'BLG-00001'}]);
  post('BLG-00003',[{kind:'HUB',subject:'BLG-00003',target:'BLG-00005'},{kind:'ROLE',subject:'BLG-00003',target:'Hub Pastor'}]);
  t.RecoveryRequests.slice(1).forEach(r=>r[5]='APPROVED');
  ctx.applyApprovedRecoveryRequests();ctx.applyApprovedRecoveryRequests();
  assert.equal(t.GroupAssignments.length,2);assert.equal(t.GroupAssignments[1][2],'APPROVED');
  assert.equal(t.Leaders[2][13],'BLG-00001');assert.equal(t.Leaders[3][13],'BLG-00001');assert.equal(t.Leaders[3][12],'Partner Pastor');
  assert.equal(t.RecoveryRequests.filter(r=>r[5]==='BLOCKED').length,3);
  assert.equal(JSON.stringify([t.Groups,t.Checkins]),original);
});
test('unknown, oversized or malicious requests cannot modify registry',()=>{
 const {t,post}=backend();
 assert.equal(post('BLG-99999',[]).success,false);
 assert.equal(post('BLG-00001',Array(101).fill({})).success,false);
 const r=post('BLG-00001',[{kind:'GROUP',subject:'BLG-00002',target:'=1+1'},{kind:'HUB',subject:'BLG-00002',target:'BLG-00003'},{kind:'ROLE',subject:'BLG-00002',target:'Hub Pastor'}]);
 assert.equal(r.invalid,3);assert.equal(t.RecoveryRequests.length,1);
});
