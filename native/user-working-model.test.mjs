import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {workspaceCLI} from './workspace-cli.ts';
import {dataCLI} from './data-cli.ts';
import {confirmUserModelProposal,proposeUserModel,userModelSnapshot} from './user-working-model.ts';

const cli=fileURLToPath(new URL('./workspace-cli.ts',import.meta.url));
function setup(t){
 const root=mkdtempSync(join(tmpdir(),'ke-user-model-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const home=join(root,'engine'),env={...process.env,KNOWLEDGE_ENGINE_HOME:home,KNOWLEDGE_PROJECT:undefined};
 return {root,home,env,ws:(...args)=>workspaceCLI(args,env)};
}
const preferred={operation:'set',key:'brief-format',category:'deliverables',preference:'Use a maindecision summary before the alternatives.',source:'user-statement',basis:'The user stated a reusable brief format preference.'};

test('only reviewed working preferences survive process and workspace changes',async t=>{
 const {root,home,env,ws}=setup(t),input=join(root,'input.json');
 const p=await ws('create','First study','--purpose','Assess a proposed process change'),q=await ws('create','Second study','--purpose','Review a supplier decision');
 const run=(...argv)=>spawnSync(process.execPath,[cli,...argv],{env,encoding:'utf8',timeout:12000});
 const checked=(...argv)=>{const r=run(...argv);assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);};
 writeFileSync(input,JSON.stringify(preferred));const proposal=checked('user-model','propose','--expected','0','--file',input);
 assert.equal(proposal.status,'pending');assert.deepEqual(checked('user-model','show').entries,[]);
 const untrusted=run('user-model','confirm',proposal.id);assert.notEqual(untrusted.status,0);assert.match(untrusted.stderr,/interactive terminal/);
 assert.deepEqual(checked('run',p.id,'consult','next').user_model.entries,[]);
 const declined=await confirmUserModelProposal(home,proposal.id,async()=>false);assert.equal(declined.applied,false);
 const approved=await confirmUserModelProposal(home,proposal.id,async review=>{
  assert.equal(review.id,proposal.id);assert.equal(review.before,null);assert.equal(review.after.preference,preferred.preference);return true;
 });assert.equal(approved.revision,1);
 const snapshot=checked('user-model','show');assert.equal(snapshot.entries[0].source,'user-statement');assert.equal(snapshot.entries[0].confirmed_revision,1);
 for(const {id} of [p,q])assert.deepEqual(checked('run',id,'consult','next').user_model,snapshot);
 assert.deepEqual((await dataCLI(['search','maindecision'],{...env,KNOWLEDGE_PROJECT:p.id})).matches,[]);
 assert.deepEqual((await ws('foundations','search','maindecision')).matches,[]);
 const another=await workspaceCLI(['user-model','show'],{...env,KNOWLEDGE_ENGINE_HOME:join(root,'other-user')});assert.deepEqual(another.entries,[]);
 const corrected=await proposeUserModel(home,1,{...preferred,preference:'Put the comparison first for most engagement notes.',source:'user-correction',basis:'The user corrected the default brief order.'});
 await confirmUserModelProposal(home,corrected.id,async review=>{assert.equal(review.before.preference,preferred.preference);return true;});
 assert.equal(checked('user-model','show').entries[0].source,'user-correction');
 const removed=await proposeUserModel(home,2,{operation:'remove',key:preferred.key,source:'user-correction',basis:'The user no longer wants this retained.'});
 await confirmUserModelProposal(home,removed.id,async()=>true);
 assert.deepEqual(checked('run',q.id,'consult','next').user_model.entries,[]);
 assert.deepEqual(checked('user-model','history').receipts.map(r=>r.operation),['remove','set','set']);
 assert.doesNotMatch(JSON.stringify(checked('user-model','history')),/maindecision|comparison first/);
});

test('bounded observations remain proposals, and competing approvals cannot overwrite a newer model',async t=>{
 const {home,ws}=setup(t);
 await assert.rejects(async()=>proposeUserModel(home,0,{...preferred,preference:'api_key: example'}),/without credentials/);
 await assert.rejects(async()=>proposeUserModel(home,0,{...preferred,category:'personal-life'}),/working preference category/);
 const a=await proposeUserModel(home,0,{...preferred,source:'working-observation',basis:'The user asked for the same brief format in two exercises.'});
 const b=await proposeUserModel(home,0,{...preferred,key:'reading-length',preference:'Prefer a short note.'});
 await assert.rejects(confirmUserModelProposal(home,a.id,async()=>{await confirmUserModelProposal(home,b.id,async()=>true);return true;}),/changed during review/);
 await assert.rejects(proposeUserModel(home,0,preferred),/revision changed/);
 assert.equal((await userModelSnapshot(home)).entries[0].key,'reading-length');
 assert.equal((await ws('user-model','proposals')).pending[0].status,'stale');
 assert.equal((await ws('user-model','discard',a.id)).status,'discarded');
});
