import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {workspaceCLI} from './workspace-cli.ts';
import {guidedConsultingCLI} from './guided-consulting-cli.ts';

async function fixture(t){
 const home=mkdtempSync(join(tmpdir(),'foundation-state-'));
 t.after(()=>rmSync(home,{recursive:true,force:true}));
 const env={...process.env,KNOWLEDGE_ENGINE_HOME:home,KNOWLEDGE_PROJECT:undefined};
 const ws=(...args)=>workspaceCLI(args,env),run=(...args)=>ws('foundations',...args);
 const project=await ws('create','Queues','--purpose','Study delays');
 const next=()=>guidedConsultingCLI(['next'],{...env,KNOWLEDGE_PROJECT:project.id});
 const file=join(project.foundational_folder,'example.md');
 writeFileSync(file,'# Queues\nMeasure peak demand before expanding capacity.\n');
 const sync=async(...args)=>(await run('sync',...args)).books[0];
 const {book}=await sync(),unit=(await run('outline',book)).nodes.find(x=>x.title==='Queues').id;
 const prepare=()=>run('prepare',book,unit),packet=await prepare();
 const fact={kind:'method',statement:'Measure peak demand before expanding capacity.',scope:'When queues grow.',passages:[1]};
 const complete=(factoids,extra={})=>{
  const input=join(home,'input.json');writeFileSync(input,JSON.stringify({packet:packet.packet,factoids,...extra}));
  return run('complete',book,unit,'--file',input);
 };
 const damage=sql=>{const db=new DatabaseSync(join(home,'.foundations','library.sqlite'));try{db.exec(sql);}finally{db.close();}};
 return {book,unit,run,next,sync,prepare,packet,fact,complete,damage,file};
}

test('empty and held reviews survive reopen and are scoped to the source edition',async t=>{
 const {packet,prepare,sync,complete,fact,next,file}=await fixture(t);
 assert.equal(packet.review_status,'unreviewed');
 await complete([]);await complete([]);
 assert.equal((await prepare()).review_status,'empty');
 assert.equal((await sync()).review.empty,1);
 assert.equal((await next()).action,'prepare-foundations');
 await complete([fact]);
 const variant={...fact,statement:fact.statement+'!'};
 const held=await complete([variant]);assert.equal(held.review_status,'held');
 assert.equal((await prepare()).review_status,'held');
 assert.equal((await sync()).next,'resolve-review');
 assert.equal((await sync()).review.pending.offset,0);
 await complete([variant],{review:{token:held.token,reason:'Independent application.'}});
 assert.equal((await sync()).review.held,0);
 assert.equal((await prepare()).review_status,'stored');
 writeFileSync(file,'# Queues\nA new edition with different advice.\n');
 assert.equal((await sync()).next,'prepare-packet');
 await assert.rejects(complete([fact]),/changed|unknown/i);
});

test('explicit retry rebuilds a partial tree and restores valid same-edition citations',async t=>{
 const {book,sync,damage,complete,fact,run,next}=await fixture(t);
 const {stored:[id]}=await complete([fact]);
 damage("DELETE FROM source_nodes WHERE kind='passage'");
 assert.equal((await sync()).next,'retry-source');
 assert.equal((await next()).action,'prepare-foundations');
 const recovered=await sync('--retry');assert.equal(recovered.status,'ready');assert.equal(recovered.usable_concepts,1);
 assert.equal((await run('get',id)).book,book);
 assert.equal((await next()).action,'choose-approach');
 damage("UPDATE passages SET text='Changed quotation'");
 assert.equal((await sync()).next,'check-citations');
 assert.equal((await next()).action,'prepare-foundations');
 assert.deepEqual((await run('tree',book)).concepts,[]);
 await assert.rejects(run('get',id),/stale/);
 assert.equal((await sync('--retry')).usable_concepts,1);
 assert.equal((await run('get',id)).citations[0].quote.includes('Measure peak'),true);
});
