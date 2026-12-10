import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {canonicalJSON,jsonRevision} from './canonical.ts';
import {LedgerReader} from './ledger-reader.ts';
const schema=readFileSync(new URL('./ledger-schema.sql',import.meta.url),'utf8');
const uuid=()=>randomUUID().replaceAll('-','');
export function initLedger(db:DatabaseSync,identity=uuid()){db.exec('PRAGMA busy_timeout=10000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');db.exec(schema);db.prepare("INSERT OR IGNORE INTO metadata VALUES('identity',?)").run(identity);}
export class LedgerStore extends LedgerReader {
 private readonly checkActive:()=>void;
 constructor(db:DatabaseSync,checkActive=()=>{}){super(db);this.checkActive=checkActive;}
 transaction<T>(work:()=>T):T {this.checkActive();const db=this.db,nested=db.isTransaction,id='s'+uuid();db.exec(nested?'SAVEPOINT '+id:'BEGIN IMMEDIATE');try{const r=work();if(r instanceof Promise)throw new Error('Expected synchronous transaction');db.exec(nested?'RELEASE '+id:'COMMIT');return r;}catch(e){db.exec(nested?'ROLLBACK TO '+id+'; RELEASE '+id:'ROLLBACK');throw e;}}
 ingest(book:string,raw:string){
  if(!/^[a-z0-9][a-z0-9-]{0,79}$/.test(book))throw new Error('Invalid book ID');
  const canonical=canonicalJSON(raw),version=jsonRevision(canonical);
  const t=JSON.parse(canonical,(_k:string,v:unknown,c?:{source?:string})=>typeof v==='number'?JSON.rawJSON(c!.source!):v);
  if(JSON.stringify(t.schema_version)!=='1'||t.tree?.kind!=='book'||typeof t.source?.sha256!=='string'||!/^[0-9a-f]{64}$/.test(t.source.sha256))throw new Error('Invalid book export');
  const db=this.db;return this.transaction(()=>{
   const old=db.prepare('SELECT version FROM books WHERE id=?').get(book);
   const indexed=db.prepare('SELECT 1 FROM source_nodes WHERE book=? AND version=? LIMIT 1').get(book,version);
   const known=db.prepare('SELECT 1 FROM versions WHERE book=? AND version=?').get(book,version);
   if(!known)db.prepare('INSERT INTO versions VALUES(?,?,?)').run(book,version,canonicalJSON(JSON.stringify({title:t.tree.title,source:t.source,extractor:t.extractor})));
   if(!indexed||!known){
    const add=db.prepare('INSERT INTO source_nodes VALUES(?,?,?,?,?,?,?,?)'),end=db.prepare('UPDATE source_nodes SET end_position=? WHERE book=? AND version=? AND id=?');
    const passage=db.prepare('INSERT INTO passages(book,version,id,ordinal,section,text,locator) VALUES(?,?,?,?,?,?,?)');
    const seen=new Set<string>(),orders=new Set<number>();let pos=0;const stack=[{node:t.tree,parent:null as null|string,section:'',exit:false}];
    while(stack.length){const state=stack.pop()!,{node,parent,exit}=state;const {id,kind}=node;if(exit){if(!indexed)end.run(pos,book,version,id);continue;}
     if(typeof id!=='string'||seen.has(id))throw new Error('Invalid or repeated node ID');seen.add(id);
     if(!indexed){const {children,text,parent_id,...meta}=node;add.run(book,version,id,parent,pos,pos+1,kind,canonicalJSON(JSON.stringify(meta)));}pos++;
     if(!known&&kind==='passage'){const token=JSON.stringify(node.order),order=Number(token);if(!/^-?\d+$/.test(token)||!Number.isSafeInteger(order)||orders.has(order)||typeof node.text!=='string')throw new Error('Invalid text or repeated passage order');orders.add(order);passage.run(book,version,id,order,state.section,node.text,canonicalJSON(JSON.stringify(node.locator)));}
     stack.push({...state,exit:true});for(const child of [...(node.children??[])].reverse())stack.push({node:child,parent:id,section:node.title??state.section,exit:false});
    }
   }
   if(old?.version===version)return {changed:false,version,passages:0};
   if(old)db.prepare('DELETE FROM passage_search WHERE rowid IN (SELECT rowid FROM passages WHERE book=?)').run(book);
   let count=0;const addFts=db.prepare('INSERT INTO passage_search(rowid,text) VALUES(?,?)');
   for(const r of db.prepare('SELECT rowid,text FROM passages WHERE book=? AND version=?').iterate(book,version)){addFts.run(r.rowid,r.text);count++;}
   db.prepare('INSERT INTO books VALUES(?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version').run(book,version);
   return {changed:true,version,passages:count};
  });
 }
}
