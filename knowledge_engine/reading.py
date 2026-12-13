"""Adapt a checked local Book Tree bundle to Knowledge Engine's versioned tree."""
from base64 import b64encode
from hashlib import sha256
from . import engines as reader
from pathlib import Path
from tempfile import TemporaryDirectory

MAX_RENDER_BYTES = 24 * 1024 * 1024


def _renders(folder, spreads):
    images = {}
    size = 0
    for spread in spreads:
        for item in [spread, *spread['pages']]:
            if 'render' not in item:
                continue
            name = item['render']
            data = (folder / name).read_bytes()
            size += len(data)
            if size > MAX_RENDER_BYTES:
                raise ValueError('Visual export exceeds 24 MiB of PNG data; select fewer pages')
            images[name] = {'sha256': sha256(data).hexdigest(), 'png': b64encode(data).decode('ascii')}
    return images


def _index(reader, book, review):
    nodes = {p['id']: p for p, _ in reader.leaves(book['tree'])}
    for i, chunk in enumerate(review['chunks']):
        for ref in chunk['passages']:
            nodes[ref].setdefault('reading_units', []).append(i)
    if any(p['text'].strip() and not p.get('reading_units') for p in nodes.values()):
        raise ValueError('Incomplete reading unit coverage')
    for spread in review['spreads']:
        for page in spread['pages']:
            for ref in page['source']:
                if nodes[ref['passage']]['locator']['page'] != page['page']:
                    raise ValueError('Visual reference does not match its source page')


def _extract(reader, source, folder, visual_pages, left):
    try:
        reader.build(source, 'text', folder, visual_pages=visual_pages, first_left=int(left=='odd'))
    except ValueError as error:
        # Preserve the collection's needs-ocr state for a completely unreadable PDF.
        if visual_pages or source.suffix.lower() != '.pdf' or not str(error).startswith(('No text passages', 'No readable text')):
            raise
        book = reader.parse_source(source, True)
        coverage = book['coverage']
        if len(coverage['empty_text_pages']) != coverage['pages'] or reader.digest_file(source) != book['source']['sha256']:
            raise
        return book, {'schema': 'book-review/1', 'status': 'needs-ocr', 'unstructured': None,
                      'chunks': [], 'spreads': [], 'missing_text_pages': coverage['empty_text_pages']}
    return reader.checked_bundle(folder)

def read_book(root, relative, visual_pages=None, left='even', export=False):
    source = (root / relative).resolve(strict=True)
    if not source.is_relative_to(root) or source.relative_to(root) != Path(relative):
        raise ValueError('Source must remain inside the original root')
    if left not in ('even', 'odd') or (visual_pages is not None and not visual_pages.strip()):
        raise ValueError('Invalid spread selection')
    if visual_pages is not None and not export:
        raise ValueError('Select visual pages in a PDF export')
    with TemporaryDirectory(prefix='ke-reading-') as tmp:
        folder = Path(tmp) / 'evidence'
        book, review = _extract(reader, source, folder, visual_pages, left)
        _index(reader, book, review)
        book['source']['path'] = relative
        book['tree']['reading'] = {'schema': review['schema'], 'status': review['status'],
                                   'units': len(review['chunks']), 'unstructured': review['unstructured']}
        if export:
            review['source'] = book['source'].copy()
            review['renders'] = _renders(folder, review['spreads'])
            book['reading'] = review
        return book