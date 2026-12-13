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
 from knowledge_engine.reading import read_book
 book=read_book(root,source,**json.loads(sys.argv[5]))
json.dump(book,sys.stdout,ensure_ascii=True)`;
async function ownedFile(root:string, name:string) {
  if(isAbsolute(name)) throw new Error('Expected a relative document path');
  const source=await realpath(resolve(root,name)), rel=relative(root,source);
  if(!rel || rel==='..' || rel.startsWith('..'+sep) || isAbsolute(rel) || !(await stat(source)).isFile()) throw new Error('Document outside source root or not a file');
  return rel;
}
type Reading = {visual_pages?: string; left?: 'even'|'odd'; export?:boolean};
type Request = {root:string; source:string; docling?:{exportPath:string;uri?:string}; reading?:Reading};
export async function parseDocumentJSON(request: Request, options: {python?:string; signal?:AbortSignal}={}) {
  const python=options.python ?? process.env.KE_PARSER_PYTHON;
  if (!python || !isAbsolute(python) || !isAbsolute(request.root)) throw new Error('Expected an absolute interpreter and source root');
  if(request.docling && request.reading) throw new Error('Reading options apply to original books only');
  const root=await realpath(request.root), rel=await ownedFile(root,request.source);
  const format=request.docling?'docling':extname(rel).toLowerCase().slice(1);
  if(!['pdf','epub','docling'].includes(format)) throw new Error('Expected PDF, EPUB, or a Docling export');
  const extra=request.docling?[await ownedFile(root,request.docling.exportPath),request.docling.uri??'']:[JSON.stringify(request.reading??{})];
  const {stdout}=await execute(python,['-I','-B','-c',bridge,engine,format,root,rel,...extra],{cwd:engine,timeout:120000,maxBuffer:64*1024*1024,signal:options.signal,encoding:'utf8'});
  const book=JSON.parse(stdout), hash=/^[a-f0-9]{64}$/;
  if(book?.source?.path!==rel || !hash.test(book.source.sha256) || !book.tree || !book.coverage) throw new Error('Invalid parser result');
  if(format==='docling' ? !hash.test(book.source.docling_json_sha256) || !book.source.origin : book.source.format!==format) throw new Error('Invalid parser provenance');
  return stdout;
}
// Use the JSON form for versioned writes to retain integer and floating-point token types.
export async function parseDocument(...args:Parameters<typeof parseDocumentJSON>){return parseStoredJSON(await parseDocumentJSON(...args));}
