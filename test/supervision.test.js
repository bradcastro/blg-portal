
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const context = vm.createContext({console});
for (const f of ['apps-script-additions.js','apps-script-checkins.js'])
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..',f),'utf8'),context);
const H='BLG-00001', P='BLG-00002', O='BLG-00003', G='BLG-00009', X='BLG-00010';
const leaders=[{uid:H,role:'Hub Pastor'},{uid:P,role:'Partner Pastor',reportsTo:H},{uid:O,first:'Original',last:'Owner',role:'Partner Pastor'}];
const groups=[{uid:G,leaderUid:O,active:'YES',name:'Original group'},{uid:X,leaderUid:P,active:'YES',name:'Own group'}];
const pending={supervisorUid:P,groupUid:G,status:'PENDING'};
const approved={...pending,status:'APPROVED'};
const ids=arr=>Array.from(arr,x=>x.uid).sort();
test('pending requests do not grant group access',()=>{
  assert.deepEqual(ids(context.groupsAuthorizedForLeader_(P,leaders,groups,[pending])),[X]);
});
test('approved link grants supervisor and direct hub report access but never changes ownership',()=>{
  assert.deepEqual(ids(context.groupsAuthorizedForLeader_(P,leaders,groups,[approved])),[G,X]);
  assert.deepEqual(ids(context.groupsAuthorizedForLeader_(H,leaders,groups,[approved])),[G,X]);
  assert.deepEqual(ids(context.groupsAuthorizedForLeader_(O,leaders,groups,[approved])),[G]);
  const group=context.presentLeaderGroups_(P,leaders,groups,[approved]).groups.find(g=>g.uid===G);
  assert.equal(group.leaderUid,O); assert.equal(group.leaderName,'Original Owner');
  assert.equal(groups[0].leaderUid,O);
  assert.deepEqual(ids(context.presentNetwork_(H,leaders,groups,[approved]).subordinates[0].groups),[G,X]);
  assert.deepEqual(ids(context.presentNetwork_(P,leaders,groups,[approved]).directGroups),[G,X]);
});
test('revoked and inactive supervision no longer grants access',()=>{
  assert.deepEqual(ids(context.groupsAuthorizedForLeader_(P,leaders,groups,[{...approved,status:'REVOKED'}])),[X]);
  assert.deepEqual(ids(context.groupsAuthorizedForLeader_(P,leaders,[{...groups[0],active:'NO'},groups[1]],[approved])),[X]);
});
test('multiple approved links do not duplicate group reporting',()=>{
  assert.deepEqual(ids(context.groupsAuthorizedForLeader_(H,leaders,groups,[approved,approved,{...approved,supervisorUid:H}])),[G,X]);
});
test('dashboard requests are not reported or cleared before approval',()=>{
  const html=fs.readFileSync(path.join(__dirname,'..','hub-portal.html'),'utf8');
  assert.match(html,/getHubDashboard/); assert.match(html,/requestGroupAssignment/);
  assert.match(html,/Request sync of/); assert.doesNotMatch(html,/localStorage\.removeItem\(lsKey/);
  assert.doesNotMatch(html,/localData\.groups\.push\(verifiedGroup\)/);
  const script=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1]; new vm.Script(script);
});

test('registry request is idempotent, never approves itself, and leaves group rows untouched',()=>{
  const lr=[['UID','First Name','Last Name','Email','Phone','Country','State','City','Referral','Registered','','','Role','ReportsTo UID'],[P,'Pastor','','','','','','','','','','','Partner Pastor',H],[O,'Owner','','','','','','','','','','','Partner Pastor','']];
  const gr=[['Group UID','Current Leader UID','Group Name','Country','State','City','Created Date','Active'],[G,O,'Original','','','','','YES']];
  const requests=[['Supervisor UID','Group UID','Status','Requested At','Removal Requested At']];
  const tables={Leaders:lr,Groups:gr,GroupAssignments:requests};
  context.SpreadsheetApp={getActiveSpreadsheet:()=>({getSheetByName:name=>tables[name] ? {
    getDataRange:()=>({getValues:()=>tables[name].map(row=>row.slice())}),
    appendRow:row=>tables[name].push(row),
    getRange:(row,col)=>({setValue:value=>{tables[name][row-1][col-1]=value;}})
  } : null}),flush:()=>{}};
  context.LockService={getScriptLock:()=>({waitLock:()=>{},releaseLock:()=>{}})};
  const body={type:'requestGroupAssignment',supervisorUid:P,groupUid:'GRP-00009'};
  assert.equal(context.handleGroupAssignmentRequest_(body).status,'PENDING');
  assert.equal(context.handleGroupAssignmentRequest_(body).status,'PENDING');
  assert.equal(requests.length,2);
  assert.equal(context.handleGetHubDashboard_(P).groups.length,0);
  requests[1][2]='APPROVED';
  assert.equal(context.handleGetHubDashboard_(P).groups[0].leaderUid,O);
  assert.equal(context.handleGroupAssignmentRequest_({...body,type:'requestGroupRemoval'}).status,'REMOVAL_REQUESTED');
  assert.equal(requests[1][2],'APPROVED');
  requests[1][2]='REVOKED';
  assert.equal(context.handleGetHubDashboard_(P).groups.length,0);
  assert.equal(gr[1][1],O);
});
