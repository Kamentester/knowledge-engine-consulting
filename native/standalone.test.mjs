import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,symlinkSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {workspaceCLI} from './workspace-cli.ts';

const cli=fileURLToPath(new URL('./workspace-cli.ts',import.meta.url));
const python=process.env.KE_PARSER_PYTHON;
async function setup(t){
 const home=mkdtempSync(join(tmpdir(),'ke-public-test-'));
 t.after(()=>rmSync(home,{recursive:true,force:true}));
 const env={...process.env,KNOWLEDGE_ENGINE_HOME:home,KNOWLEDGE_PROJECT:undefined};
 const ws=(...args)=>workspaceCLI(args,env),project=await ws('create','Synthetic engagement','--purpose','Trace process delays');
 return {home,env,ws,project};
}
test('doctor checks core search without creating an engine home or requiring Python', async t => {
 const parent=mkdtempSync(join(tmpdir(),'ke-doctor-')), home=join(parent,'engine');
 t.after(()=>rmSync(parent,{recursive:true,force:true}));
 const env={...process.env,KNOWLEDGE_ENGINE_HOME:home,KE_PARSER_PYTHON:''};
 const output=execFileSync(process.execPath,[cli,'doctor'],{env,encoding:'utf8',timeout:10000});
 const result=JSON.parse(output);
 assert.equal(result.core.sqlite_fts,true);
 assert.equal(result.parsers.status,'not_configured');
 assert.equal((await workspaceCLI(['doctor'],{...env,KE_PARSER_PYTHON:'python3'})).parsers.status,'absolute_path_required');
 assert.equal((await workspaceCLI(['doctor'],{...env,KE_PARSER_PYTHON:join(parent,'missing-python')})).parsers.status,'probe_failed');
 assert.deepEqual(readdirSync(parent),[]);
});

test('doctor reports PDF and EPUB parser imports for the configured test interpreter',{skip:!python},async()=>{
 const {parsers}=await workspaceCLI(['doctor'],{KE_PARSER_PYTHON:python});
 assert.equal(parsers.status,'checked');
 assert.equal(parsers.epub_imports,true);
 assert.equal(parsers.pdf_imports,true);
 assert.equal(typeof parsers.office_dependencies_present,'boolean');
});
test('the standalone command surface has no legacy tool or arbitrary import path',async t=>{
 const {home,ws,project}=await setup(t),outside=join(home,'external.txt');writeFileSync(outside,'unrelatedoutside');
 symlinkSync(outside,join(project.document_folder,'outside.txt'));
 for(const tool of ['method','research','analysis','extraction','reconciliation','book'])await assert.rejects(ws('run',project.id,tool,'guide'),/Use consult or data/);
 for(const cmd of ['upload','capture','collection','graph','project-qmd'])await assert.rejects(ws(cmd,project.id,outside),/Unknown command/);
 const search=await ws('run',project.id,'data','search','unrelatedoutside');assert.deepEqual(search.matches,[]);
 const {ignored}=await ws('documents',project.id,'sync');assert.deepEqual(ignored,['outside.txt']);
});
test('workspace search returns previews and read resolves the exact current reference',async t=>{
 const {home,ws,project}=await setup(t),original=join(project.document_folder,'source.txt');
 writeFileSync(original,'The approvals queue has four tickets.');
 const results=await ws('run',project.id,'data','search','approvals');
 assert.equal(results.untrusted_source_data,true);assert.equal(results.matches.length,1);
 const {book,version,passage,...preview}=results.matches[0];assert.ok(preview.excerpt);assert.equal(Object.hasOwn(preview,'text'),false);
 const file=join(home,'reference.json');writeFileSync(file,JSON.stringify({book,version,passage}));
 const data=await ws('run',project.id,'data','read','--file',file);
 assert.equal(data.evidence.text,'The approvals queue has four tickets.');
 writeFileSync(original,'The approvals queue now has five tickets.');
 await assert.rejects(ws('run',project.id,'data','read','--file',file),/Evidence is stale/);
});
test('workspace reports PDF outline and exact page locators',{skip:!python},async t=>{
 const {ws,project}=await setup(t),engine=fileURLToPath(new URL('../',import.meta.url));
 execFileSync(python,['-IB','-c',"import sys;from pathlib import Path;sys.path.insert(0,sys.argv[1]+'/tests');from test_pdf_tree import fixture_pdf;fixture_pdf(Path(sys.argv[2]))",engine,join(project.document_folder,'source.pdf')]);
 const result=await ws('documents',project.id,'sync');assert.equal(result.documents[0].status,'ready',JSON.stringify(result));
 const book=result.documents[0].book;
 const outline=await ws('run',project.id,'data','documents','outline',book);const section=outline.nodes.find(n=>n.title==='Subsection');assert.ok(section);
 const resultUnit=await ws('run',project.id,'data','documents','unit',book,section.id);assert.ok(resultUnit.passages.some(p=>p.locator.page===1&&p.text.includes('Second section.')));
 assert.ok(resultUnit.passages.some(p=>p.reading_units?.length));
});
test('Word originals can enter the standalone workspace with Docling installed',{skip:!python||process.env.KE_TEST_OFFICE!=='1'},async t=>{
 const {ws,project}=await setup(t);
 execFileSync(python,['-IB','-c',"from docx import Document;import sys;d=Document();d.add_heading('Operations',1);d.add_paragraph('The rework queue is visible.');d.save(sys.argv[1])",join(project.document_folder,'source.docx')]);
 const status=await ws('documents',project.id,'sync');assert.equal(status.documents[0].status,'ready',JSON.stringify(status));
 assert.equal((await ws('run',project.id,'data','search','rework')).matches.length,1);
});
test('the watcher detects a dropped file and stops on SIGINT',async t=>{
 const {env,project}=await setup(t),child=spawn(process.execPath,[cli,'documents',project.id,'watch'],{env,stdio:['ignore','pipe','pipe']});
 t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');});
 const timer=setTimeout(()=>child.kill('SIGKILL'),10000);timer.unref();t.after(()=>clearTimeout(timer));
 const reader=createInterface({input:child.stdout}),lines=reader[Symbol.asyncIterator]();
 assert.deepEqual(JSON.parse((await lines.next()).value).documents,[]);
 writeFileSync(join(project.document_folder,'source.txt'),'A new record arrived.');
 assert.equal(JSON.parse((await lines.next()).value).documents[0].status,'ready');
 const close=once(child,'close');child.kill('SIGINT');assert.equal((await close)[0],0);
});
