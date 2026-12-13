import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {parseDocumentJSON} from './parsers.ts';
import {initLedger,LedgerStore} from './ledger-store.ts';
import {SourceNavigation} from './source-navigation.ts';

const engine=resolve(import.meta.dirname,'..');
const python=process.env.KE_PARSER_PYTHON;
const sha=data=>createHash('sha256').update(data).digest('hex');
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'ke-reader-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const root=join(dir,'books');mkdirSync(root);
  const made=spawnSync(python,['-IB','-c',`import json,sys
from pathlib import Path
sys.path[:0]=[sys.argv[1],sys.argv[1]+'/tests']
from test_book_tree import make_book
from test_pdf_tree import fixture_pdf
from knowledge_engine.book_tree import extract_book
from knowledge_engine.pdf_tree import extract_pdf
p=Path(sys.argv[2]); make_book(p/'tiny.epub'); fixture_pdf(p/'tiny.pdf')
import pypdfium2 as pdf
with pdf.PdfDocument.new() as blank:
 blank.new_page(200,300).close(); blank.save(p/'blank.pdf')
print(json.dumps([extract_book(p,'tiny.epub'),extract_pdf(p,'tiny.pdf')]))`,engine,root],{encoding:'utf8',timeout:20000});
  assert.equal(made.status,0,made.stderr);
  return {dir,root,original:JSON.parse(made.stdout)};
}
function passages(n){return n.kind==='passage'?[n]:n.children.flatMap(passages);}

test('both editions preserve native passage identity, locators and prior ledger versions',{skip:!python},async t=>{
  const {root,original}=fixture(t);
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());initLedger(db);
  const ledger=new LedgerStore(db), nav=new SourceNavigation(db);
  for(const old of original){
    const source=old.source.path, id=old.source.format;
    const previous=ledger.ingest(id,JSON.stringify(old));
    const raw=await parseDocumentJSON({root,source});const next=JSON.parse(raw);
    assert.equal(next.source.sha256,old.source.sha256);
    assert.equal(next.tree.reading.status,'unreviewed');assert.ok(next.tree.reading.units>0);
    assert.deepEqual(passages(next.tree).map(({reading_units,...p})=>p),passages(old.tree));
    const edition=ledger.ingest(id,raw);assert.notEqual(edition.version,previous.version);
    assert.equal(ledger.ingest(id,await parseDocumentJSON({root,source})).changed,false);
    assert.equal(nav.unit(id,old.tree.id,previous.version).stale,true);
    const current=nav.unit(id,old.tree.id,edition.version);
    assert.ok(current.passages.some(p=>p.reading_units?.length));
    assert.equal(current.passages.length,passages(old.tree).length);
  }
});

test('selected PDF pages retain native passages, images and links to the source', {skip:!python},async t=>{
  const {root}=fixture(t);
  const book=JSON.parse(await parseDocumentJSON({root,source:'tiny.pdf',reading:{export:true,visual_pages:'1'}}));
  assert.equal(book.source.sha256,sha(readFileSync(join(root,'tiny.pdf'))));
  const page=book.reading.spreads[0].pages[0], image=book.reading.renders[page.render];
  assert.equal(sha(Buffer.from(image.png,'base64')),image.sha256);
  assert.ok(page.blocks.some(b=>b.text.includes('First section.')));
  assert.equal(page.source[0].passage,passages(book.tree)[0].id);
  assert.equal(book.reading.status,'unreviewed');
});

test('reject escaping sources, non-PDF visual requests and out-of-range selections',{skip:!python},async t=>{
  const {root,dir}=fixture(t);
  copyFileSync(join(root,'tiny.pdf'),join(dir,'outside.pdf'));symlinkSync(join(dir,'outside.pdf'),join(root,'escape.pdf'));
  await assert.rejects(parseDocumentJSON({root,source:'escape.pdf'}),/outside source root/);
  for(const source of ['tiny.epub','tiny.pdf']){
    await assert.rejects(parseDocumentJSON({root,source,reading:{export:true,visual_pages:'2'}}),/fixed-page PDF|outside document/);
  }
});