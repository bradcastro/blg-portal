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
test('confirmation is required only for new relationships; cancel and offline preserve cache',async()=>{
 const harness = new Function('demo','fail','data','accept',`let session={uid:'BLG-00001'},recoverySession=null,localData=data,calls=[],status={style:{}},BLGCheckin={demoFromLocation:()=>demo},prompts=0;const document={getElementById:()=>status};const gid=x=>x;const confirm=()=>{prompts++;return accept};const apiGet=async()=>({found:true});const renderDashboard=()=>{};const loadBatchGroups=async()=>{};const apiPost=async p=>{calls.push(p);if(fail&&calls.length===1)throw Error('offline');return {success:true,recoveryVersion:2,preview:p.confirmed?[]:p.candidates,applied:p.confirmed?p.candidates.length:0}};${client};return async()=>{await syncDeviceRecovery();await syncDeviceRecovery();return {calls,status,localData,prompts}};`);
 const data={groups:Array.from({length:101},(_,i)=>({uid:'GRP-'+String(i+100).padStart(5,'0')}))};
 const failed=await harness(false,true,data,true)();
 assert.deepEqual(failed.calls.map(c=>[c.candidates.length,c.confirmed]),[[100,false],[100,false],[1,false],[100,true],[1,true]]);assert.deepEqual(failed.localData,data);assert.equal(failed.prompts,1);
 const canceled=await harness(false,false,data,false)();assert.ok(canceled.calls.every(c=>!c.confirmed));assert.deepEqual(canceled.localData,data);
 assert.equal((await harness(true,false,data,true)()).calls.length,0);
});
function backend(){
  const t={Leaders:[['UID','First Name','Last Name','Email','Phone','Country','State','City','Referral','Date','Groups','Network','Role','Reports To UID'],['BLG-00001','Hub','','','','','','','','','','','Hub Pastor',''],['BLG-00002','Partner','','','','','','','','','','','Partner Pastor',''],['BLG-00003','Owner','','','','','','','','','','','Partner Pastor','BLG-00001'],['BLG-00004','New','','','','','','','','','','','',''],['BLG-00005','Other Hub','','','','','','','','','','','Hub Pastor','']],Groups:[['Group UID','Leader UID','Group Name','Country','State','City','Created Date','Active','Original Owner UID'],['BLG-00021','BLG-00003','Other','','','','','YES','BLG-00003'],['BLG-00022','BLG-00002','Own','','','','','YES','BLG-00002'],['BLG-00023','BLG-00003','Inactive','','','','','NO','BLG-00003']],GroupAssignments:[['Supervisor UID','Group UID','Status','Requested At','Removal Requested At']],RecoveryRequests:[['Recovery Key','Reported By','Relationship','Subject UID','Target','Decision','Review Note','Received At','Processed At']],SyncLog:[['Sync Key','Leader UID','First Sync','Last Sync','Candidates','New Requests','Existing / Matching','Invalid']],Checkins:[['immutable'],['history']]};
  const sheet=(name)=>({getLastRow:()=>t[name].length,appendRow:r=>t[name].push(Array.from(r)),getRange:(r,c)=>({setValues:rows=>rows.forEach((row,i)=>{t[name][r+i-1] ||= [];row.forEach((v,j)=>t[name][r+i-1][c+j-1]=v)}),setValue:v=>{t[name][r-1][c-1]=v}})});
  const ctx=vm.createContext({LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},SpreadsheetApp:{flush(){}},Utilities:{formatDate:()=> '2026-12-17'},Session:{getScriptTimeZone:()=> 'UTC'},Logger:{log(){}}});
  vm.runInContext(code,ctx);ctx.readSheet_=name=>t[name]?{headers:t[name][0],rows:t[name].slice(1).map(r=>r.slice()),sheet:sheet(name)}:null;
  return {t,ctx,post:(uid,candidates,confirmed=false)=>plain(ctx.handleGroupAssignmentRequest_({type:'requestGroupAssignment',recoveryVersion:2,supervisorUid:uid,candidates,confirmed}))};
}
test('preview never changes relationships; explicit confirmation applies only missing links and retries deduplicate',()=>{
 const {t,post}=backend(), before=JSON.stringify([t.Leaders,t.Groups,t.GroupAssignments,t.Checkins]);
 const list=[{kind:'GROUP',subject:'BLG-00002',target:'GRP-00021'},{kind:'GROUP',subject:'BLG-00002',target:'BLG-00022'},{kind:'HUB',subject:'BLG-00002',target:'BLG-00001'}];
 const preview=post('BLG-00001',list);assert.equal(preview.preview.length,2);assert.equal(t.RecoveryRequests.length,1);assert.equal(JSON.stringify([t.Leaders,t.Groups,t.GroupAssignments,t.Checkins]),before);
 const applied=post('BLG-00001',preview.preview,true);assert.equal(applied.applied,2);assert.equal(t.GroupAssignments.length,2);assert.equal(t.Leaders[2][13],'BLG-00001');
 assert.equal(post('BLG-00001',list,true).applied,0);assert.equal(post('BLG-00002',list,true).applied,0);assert.equal(t.RecoveryRequests.length,3);
 assert.equal(t.SyncLog.length,3);
});
test('conflicts, unrelated nested group, inactive groups, and previously removed links never overwrite records',()=>{
 const {t,post}=backend(), original=JSON.stringify([t.Groups,t.Checkins]);
 const list=[{kind:'GROUP',subject:'BLG-00002',target:'BLG-00021'},{kind:'HUB',subject:'BLG-00002',target:'BLG-00001'}];
 assert.equal(post('BLG-00005',[list[0]],true).blocked,1);
 assert.equal(post('BLG-00001',list,true).applied,2);
 const r=post('BLG-00002',[{kind:'GROUP',subject:'BLG-00002',target:'BLG-00023'},{kind:'HUB',subject:'BLG-00002',target:'BLG-00005'},{kind:'ROLE',subject:'BLG-00002',target:'Hub Pastor'}],true);
 assert.equal(r.blocked,3);assert.equal(t.Leaders[2][13],'BLG-00001');assert.equal(t.Leaders[2][12],'Partner Pastor');
 t.GroupAssignments.splice(1,1);assert.equal(post('BLG-00002',[list[0]],true).applied,0);
 assert.equal(JSON.stringify([t.Groups,t.Checkins]),original);
});
test('unknown, oversized or malicious requests cannot modify registry',()=>{
 const {t,post}=backend();
 assert.equal(post('BLG-99999',[]).success,false);
 assert.equal(post('BLG-00001',Array(101).fill({})).success,false);
 const r=post('BLG-00001',[{kind:'GROUP',subject:'BLG-00002',target:'=1+1'},{kind:'HUB',subject:'BLG-00002',target:'BLG-00003'},{kind:'ROLE',subject:'BLG-00002',target:'Hub Pastor'}],true);
 assert.equal(r.invalid,3);assert.equal(t.RecoveryRequests.length,1);
});
