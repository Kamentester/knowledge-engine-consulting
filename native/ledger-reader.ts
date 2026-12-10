import {DatabaseSync} from 'node:sqlite';
import {parseStoredJSON} from './canonical.ts';
import type {SQLInputValue} from 'node:sqlite';
export type PassageRef = {book:string; version:string; passage:string};
const stop=new Set('the and that this with from have were was for are but not they their you your his her had has which would could one can all into than more what'.split(' '));
import unicode from './search-unicode.json' with {type:'json'};
function word(cp:number){let a=0,b=unicode.ranges.length;while(a<b){const m=(a+b)>>>1,[lo,hi]=unicode.ranges[m];if(cp<lo)b=m;else if(cp>hi)a=m+1;else return true;}return false;}
export function terms(query:string,limit=32){
 const counts=new Map<string,number>();let token='',len=0;
 const flush=()=>{if(len>=3&&!stop.has(token))counts.set(token,(counts.get(token)??0)+1);token='';len=0;};
 for(const c of query)for(const folded of ((unicode.fold as Record<string,string>)[c]??c)){if(word(folded.codePointAt(0)!)){token+=folded;len++;}else flush();}flush();
 return [...counts.keys()].sort((a,b)=>counts.get(b)!-counts.get(a)!).slice(0,limit);
}
export function matchQuery(query:string){return terms(query).map(w=>'"'+w+'"').join(' OR ');}
function bound(n:number,max:number){if(!Number.isInteger(n)||n<1||n>max)throw new Error(`Search limit must be 1..${max}`);}
const parse=(value:unknown)=>parseStoredJSON(String(value));
// The caller owns the connection lifetime and holds any required project lease.
export class LedgerReader {
  db:DatabaseSync;
  constructor(db:DatabaseSync){this.db=db;}
  search(query:string, limit=10,book?:string,books?:string[]){
    bound(limit,50);if(books!==undefined && (book!==undefined||!Array.isArray(books)||books.length>256||books.some(k=>typeof k!=='string'||!/^[a-z0-9][a-z0-9-]{0,79}$/.test(k))))throw new Error('Invalid scoped book list');
    const match=matchQuery(query);if(!match||books?.length===0)return [];
    let sql=`SELECT p.book,p.version,p.id AS passage,p.section,p.text,p.ordinal,p.locator,bm25(passage_search) AS score,snippet(passage_search,0,'','',' … ',48) AS excerpt FROM passage_search JOIN passages p ON p.rowid=passage_search.rowid JOIN books b ON b.id=p.book AND b.version=p.version WHERE passage_search MATCH ?`;
    const args:SQLInputValue[]=[match];if(book){sql+=' AND p.book=?';args.push(book);}if(books){sql+=' AND p.book IN ('+books.map(()=>'?').join(',')+')';args.push(...books);}
    return this.db.prepare(sql+' ORDER BY score LIMIT ?').all(...args,limit).map(r=>({...r,locator:parse(r.locator)}));
  }
  evidence(ref:PassageRef,context=1){
    if(!Number.isInteger(context)||context<0||context>2)throw new Error('Context must be 0..2 passages per side');
    const {book,version,passage}=ref;
    const row=this.db.prepare('SELECT book,version,id AS passage,section,text,ordinal,locator FROM passages WHERE book=? AND version=? AND id=?').get(book,version,passage);
    if(!row)throw new Error('Citation target does not exist');
    const current=this.db.prepare('SELECT version FROM books WHERE id=?').get(book);
    const neighbors=this.db.prepare('SELECT id AS passage,text,ordinal,section FROM passages WHERE book=? AND version=? AND ordinal BETWEEN ? AND ? AND id!=? ORDER BY ordinal').all(book,version,Number(row.ordinal)-context,Number(row.ordinal)+context,passage);
    return {...row,text:String(row.text),locator:parse(row.locator),stale:current?.version!==version,context:neighbors,source:parse(this.db.prepare('SELECT metadata FROM versions WHERE book=? AND version=?').get(book,version)?.metadata)};
  }
}
