import {parseStoredJSON} from './canonical.ts';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {realpath, stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {isAbsolute, relative, resolve, sep, extname} from 'node:path';

const execute = promisify(execFile);
const engine = fileURLToPath(new URL('../', import.meta.url));
// Call parser functions directly. Their CLI wrappers can also modify project state.
const bridge = `import json,sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
root,source=Path(sys.argv[3]),sys.argv[4]
if sys.argv[2]=='docling':
 from knowledge_engine.book_tree import extract_docling
 book=extract_docling(root,source,root/sys.argv[5],uri=sys.argv[6] or None)
else:
 if sys.argv[2]=='pdf':
  from knowledge_engine.pdf_tree import extract_pdf as parse
 else:
  from knowledge_engine.book_tree import extract_book as parse
 book=parse(root,source)
json.dump(book,sys.stdout,ensure_ascii=True)`;
async function ownedFile(root:string, name:string) {
  if(isAbsolute(name)) throw new Error('Expected a relative document path');
  const source=await realpath(resolve(root,name)), rel=relative(root,source);
  if(!rel || rel==='..' || rel.startsWith('..'+sep) || isAbsolute(rel) || !(await stat(source)).isFile()) throw new Error('Document outside source root or not a file');
  return rel;
}
export async function parseDocumentJSON(request: {root:string; source:string; docling?:{exportPath:string;uri?:string}}, options: {python:string; signal?:AbortSignal}) {
  if (!isAbsolute(options.python) || !isAbsolute(request.root)) throw new Error('Expected an absolute interpreter and source root');
  const root=await realpath(request.root), rel=await ownedFile(root,request.source);
  const format=request.docling?'docling':extname(rel).toLowerCase().slice(1);
  if(!['pdf','epub','docling'].includes(format)) throw new Error('Expected PDF, EPUB, or a Docling export');
  const extra=request.docling?[await ownedFile(root,request.docling.exportPath),request.docling.uri??'']:[];
  const {stdout}=await execute(options.python,['-I','-B','-c',bridge,engine,format,root,rel,...extra],{cwd:engine,timeout:120000,maxBuffer:64*1024*1024,signal:options.signal,encoding:'utf8'});
  const book=JSON.parse(stdout), hash=/^[a-f0-9]{64}$/;
  if(book?.source?.path!==rel || !hash.test(book.source.sha256) || !book.tree || !book.coverage) throw new Error('Invalid parser result');
  if(format==='docling' ? !hash.test(book.source.docling_json_sha256) || !book.source.origin : book.source.format!==format) throw new Error('Invalid parser provenance');
  return stdout;
}
// Use the JSON form for versioned writes to retain integer and floating-point token types.
export async function parseDocument(...args:Parameters<typeof parseDocumentJSON>){return parseStoredJSON(await parseDocumentJSON(...args));}
