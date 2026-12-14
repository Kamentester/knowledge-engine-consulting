import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,symlinkSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {workspaceCLI} from './workspace-cli.ts';
import {guidedConsultingCLI} from './guided-consulting-cli.ts';
import {dataCLI} from './data-cli.ts';

const cli=fileURLToPath(new URL('./workspace-cli.ts',import.meta.url));
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'ke-foundations-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const home=join(root,'engine'),env={...process.env,KNOWLEDGE_ENGINE_HOME:home,KNOWLEDGE_PROJECT:undefined},ws=(...args)=>workspaceCLI(args,env);
 return {root,home,env,ws,bound:id=>({...env,KNOWLEDGE_PROJECT:id}),create:name=>ws('create',name,'--purpose','Investigate approval throughput')};
}
const ref=({book,version,passage})=>({book,version,passage});

test('an unchanged original needs a persistent Book Tree before reuse',async t=>{
 const {home,ws}=fixture(t),{folder}=await ws('foundations','folder');
 for(const name of ['a','b'])writeFileSync(join(folder,name+'.md'),'# Method\n\nCompare possible causes.\n');
 const {books:[a,b]}=await ws('foundations','sync');
 assert.equal(a.status,'ready');
 const db=new DatabaseSync(join(home,'.foundations','library.sqlite'));
 try{db.prepare("DELETE FROM source_nodes WHERE book=? AND kind='passage'").run(a.book);}
 finally{db.close();}
 const {books}=await ws('foundations','sync');
 assert.equal(books[0].status,'failed');
 assert.match(books[0].error,/Book Tree/);
 assert.equal(books[1].status,'ready');
 await assert.rejects(ws('foundations','outline',a.book));
 await ws('foundations','outline',b.book);
});

test('one user library guides different workspaces without becoming their case evidence',async t=>{
 const {root,home,env,ws,bound,create}=fixture(t),p=await create('First engagement'),q=await create('Second engagement');
 assert.equal(p.foundational_folder,join(home,'foundational documents'));assert.equal(q.foundational_folder,p.foundational_folder);assert.notEqual(p.document_folder,q.document_folder);
 const bookPath=join(p.foundational_folder,'throughput.md'),docName=join(p.document_folder,'operations.md'),input=join(root,'response.json');
 const write=value=>writeFileSync(input,JSON.stringify(value));
 const source='# Flow\n## Constraint tracing\nObserve the limiting queue before proposing a change.\n## Warnings\nCheck upstream work before moving staff.\n';
 writeFileSync(bookPath,source);writeFileSync(docName,'# Operations\n## Approval times\nThe approval queue has 42 invoices.\n');
 symlinkSync(docName,join(p.foundational_folder,'wrong-source.md'));
 const check=spawnSync(process.execPath,[cli,'run',p.id,'consult','next'],{env,encoding:'utf8',timeout:12000});assert.equal(check.status,0,check.stderr);assert.equal(JSON.parse(check.stdout).action,'prepare-foundations');
 const {books,ignored}=await ws('foundations','sync');assert.deepEqual(ignored,['wrong-source.md']);assert.equal(books.length,1);
 const book=books[0].book,outline=await ws('foundations','outline',book);const chapter=outline.nodes.find(n=>n.title==='Flow'),section=outline.nodes.find(n=>n.title==='Constraint tracing');assert.equal(section.parent,chapter.id);
 const packet=await ws('foundations','prepare',book,chapter.id);const selected=packet.passages.find(p=>p.text.includes('limiting queue'));assert.ok(selected);
 const candidate={kind:'method',statement:'Trace the limiting queue before changing the process.',scope:'When the improvement goal is throughput.',passages:[selected.number]};
 write({packet:packet.packet,factoids:[{...candidate,passages:[300]}]});await assert.rejects(ws('foundations','complete',book,chapter.id,'--file',input),/passage numbers/);
 write({packet:packet.packet,factoids:[{...candidate,quote:'Invented'}]});await assert.rejects(ws('foundations','complete',book,chapter.id,'--file',input),/fields/);
 const response={packet:packet.packet,factoids:[candidate]};write(response);
 const id=(await ws('foundations','complete',book,chapter.id,'--file',input)).stored[0];
 assert.equal((await ws('foundations','complete',book,chapter.id,'--file',input)).stored[0],id);
 const fact=await ws('foundations','get',id);assert.equal(fact.unit,section.id);assert.equal(fact.citations[0].quote,selected.text);assert.equal(fact.role,'methodology-reference');
 const variant={...candidate,statement:'Trace the limiting queue before changing the process!'};
 write({...response,factoids:[variant]});
 const pending=await ws('foundations','complete',book,chapter.id,'--file',input);
 assert.deepEqual(pending.stored,[]);assert.deepEqual(pending.held[0].matches,[id]);
 assert.equal(pending.held[0].citations[0].quote,selected.text);
 write({...response,factoids:[variant],review:{token:'changed',reason:'Different scope'}});
 await assert.rejects(ws('foundations','complete',book,chapter.id,'--file',input),/review/i);
 const concepts=await ws('foundations','tree',book);assert.equal(concepts.concepts.length,1);assert.equal(concepts.concepts[0].unit,section.id);
 assert.equal((await ws('foundations','search','limiting queue')).matches[0].id,id);
 const other=join(root,'other-user');const outsider=(...args)=>workspaceCLI(args,{...env,KNOWLEDGE_ENGINE_HOME:other});
 assert.equal((await outsider('foundations','sync')).books.length,0);assert.deepEqual((await outsider('foundations','search','queue')).matches,[]);
 const evidence=(project,...args)=>dataCLI(args,bound(project)),consult=(project,...args)=>guidedConsultingCLI(args,bound(project));
 assert.deepEqual((await evidence(p.id,'search','limiting')).matches,[]);assert.deepEqual((await evidence(q.id,'search','invoices')).matches,[]);
 const docs=await evidence(p.id,'documents','list');assert.equal(docs.books.length,1);const doc=docs.books[0].book;
 const tree=await evidence(p.id,'documents','outline',doc);const approvals=tree.nodes.find(n=>n.title==='Approval times');assert.equal(approvals.parent,tree.nodes.find(n=>n.title==='Operations').id);
 const unit=await evidence(p.id,'documents','unit',doc,approvals.id);assert.equal(unit.role,'workspace-case-evidence');const evidenceRef=ref(unit.passages[0]);assert.match(unit.passages[0].text,/42 invoices/);
 await assert.rejects(evidence(p.id,'documents','outline',book),/Unknown book/);
 const first=await consult(p.id,'next');assert.equal(first.action,'choose-approach');assert.equal(first.suggested_foundations[0].id,id);
 const approach={approach:'Trace the queue before specifying changes.',foundations:[{id,application:'Use the source method to choose where to take observations.'}],workspace_refs:[evidenceRef],steps:[{action:'Observe approvals at two times of day',output:'Two queue counts',check:'Compare the counts with the process log'}]};
 write({...approach,workspace_refs:[ref(fact.citations[0])]});await assert.rejects(consult(p.id,'plan','--expected','0','--file',input),/workspace document references/);
 write(approach);const planned=await consult(p.id,'plan','--expected','0','--file',input);assert.equal(planned.revision,1);assert.equal(planned.next_move.action,approach.steps[0].action);
 write({...approach,workspace_refs:[],steps:[{action:'Test whether a constraint exists at all',output:'Baseline wait distribution',check:'Compare each process step'}]});
 const second=await consult(q.id,'plan','--expected','0','--file',input);assert.equal(second.next_move.action,'Test whether a constraint exists at all');
 write({result:'Recorded approval queue counts',check_result:'Compared counts with timestamped logs; one mismatch remains visible',workspace_refs:[evidenceRef]});
 assert.equal((await consult(p.id,'record','--expected','1','--file',input)).action,'review-results');
 writeFileSync(docName,'# Operations\n## Approval times\nA new count finds 13 invoices.\n');assert.equal((await consult(p.id,'next')).action,'revise-approach');assert.equal((await consult(q.id,'next')).action,'carry-out-move');
 assert.deepEqual(planned.approach.foundations[0].locations,[{passage:selected.passage,locator:selected.locator}]);
 write({...response,factoids:[variant],review:{token:pending.token,reason:'Reviewed the wording against both cited passages.'}});
 const reviewed=await ws('foundations','complete',book,chapter.id,'--file',input);
 assert.deepEqual((await ws('foundations','get',reviewed.stored[0])).identity_review.matches,[id]);
 writeFileSync(bookPath,source.replace('Observe the limiting queue','Check the available capacity'));
 assert.equal((await consult(q.id,'next')).action,'revise-approach');await assert.rejects(ws('foundations','get',id),/stale/);
 write(response);await assert.rejects(ws('foundations','complete',book,chapter.id,'--file',input),/packet changed/);
 await ws('dispose',p.id);assert.ok(existsSync(bookPath));
});

test('EPUB table of contents retains nested sections and exact source locators',{skip:!process.env.KE_PARSER_PYTHON},async t=>{
 const {ws}=fixture(t),{folder}=await ws('foundations','folder'),engine=fileURLToPath(new URL('../',import.meta.url));
 const make=spawnSync(process.env.KE_PARSER_PYTHON,['-IB','-c',"import sys;from pathlib import Path;sys.path[:0]=[sys.argv[1],sys.argv[1]+'/tests'];from test_book_tree import make_book;make_book(Path(sys.argv[2]))",engine,join(folder,'book.epub')],{encoding:'utf8'});assert.equal(make.status,0,make.stderr);
 const {books}=await ws('foundations','sync');assert.equal(books.length,1);assert.equal(books[0].status,'ready',books[0].error);assert.ok(books[0].coverage.toc_entries>=3);
 const id=books[0].book,outline=await ws('foundations','outline',id),evidence=outline.nodes.find(n=>n.title==='Evidence');assert.equal(outline.nodes.find(n=>n.id===evidence.parent).title,'Decisions');
 const packet=await ws('foundations','prepare',id,evidence.id);assert.ok(packet.passages.length);assert.ok(packet.passages.every(p=>p.locator.member&&p.locator.xpath));
 assert.ok(packet.passages.some(p=>p.reading_units?.length));
});
