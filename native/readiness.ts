import {execFile} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {promisify} from 'node:util';

const execute = promisify(execFile);
const probe = `import importlib, importlib.util, json

def available(*modules):
    try:
        for name in modules:
            importlib.import_module(name)
        return True
    except Exception:
        return False

xml = available('lxml.etree')
epub = xml and available('pypdfium2', 'pdfminer.high_level', 'PIL.Image', 'unstructured.chunking.title')
print(json.dumps({
    'epub_imports': epub,
    'pdf_imports': epub,
    'office_dependencies_present': xml and all(importlib.util.find_spec(name) is not None for name in ('docling_core', 'docling')),
}))`;

async function parserStatus(python: string | undefined) {
  if (!python) return {status: 'not_configured' as const};
  if (!isAbsolute(python)) return {status: 'absolute_path_required' as const};
  try {
    const {stdout} = await execute(python, ['-I', '-B', '-c', probe], {encoding: 'utf8', timeout: 30000, killSignal: 'SIGKILL', maxBuffer: 8192});
    const {epub_imports, pdf_imports, office_dependencies_present} = JSON.parse(stdout);
    if ([epub_imports, pdf_imports, office_dependencies_present].some(value => typeof value !== 'boolean')) {
      return {status: 'probe_failed' as const};
    }
    return {status: 'checked' as const, epub_imports, pdf_imports, office_dependencies_present};
  } catch {
    return {status: 'probe_failed' as const};
  }
}

export async function readiness(python: string | undefined) {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec("CREATE VIRTUAL TABLE readiness USING fts5(content); INSERT INTO readiness VALUES ('consulting');");
    if (!db.prepare("SELECT 1 FROM readiness WHERE readiness MATCH 'consulting'").get()) {
      throw new Error('SQLite full-text search is unavailable');
    }
  } finally {
    db.close();
  }
  return {edition: 'management-consulting', core: {sqlite_fts: true, text_intake: ['txt', 'md', 'csv', 'tsv']}, parsers: await parserStatus(python)};
}
