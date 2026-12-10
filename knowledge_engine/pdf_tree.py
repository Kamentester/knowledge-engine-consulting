"""Native-text PDF book trees with bookmark hierarchy and page/character evidence."""

import argparse
from collections import defaultdict
from contextlib import closing
import hashlib
import json
from pathlib import Path

import pypdfium2 as pdfium
from pypdfium2.version import PYPDFIUM_INFO, PDFIUM_INFO

from .book_tree import save_tree

VERSION = f'pdf-tree-2/pdfium-{PDFIUM_INFO}/pypdfium2-{PYPDFIUM_INFO}'


def extract_pdf(source_root, relative_path):
    root, relative = Path(source_root).resolve(), Path(relative_path)
    path = (root / relative).resolve()
    if relative.is_absolute() or not path.is_relative_to(root) or path.suffix.lower() != '.pdf':
        raise ValueError('PDF source must stay within the configured root')
    with path.open('rb') as stream:
        data = stream.read(150 * 1024 * 1024 + 1)
    if len(data) > 150 * 1024 * 1024:
        raise ValueError('PDF exceeds 150 MiB')
    sha = hashlib.sha256(data).hexdigest()
    def identity(kind, key):
        return kind + '-' + hashlib.sha256(f'{sha}:{VERSION}:{key}'.encode()).hexdigest()[:32]
    try:
        document = pdfium.PdfDocument(data)
    except pdfium.PdfiumError as error:
        raise ValueError(f'Invalid PDF: {error}') from error
    with document:
        if not 1 <= len(document) <= 5000:
            raise ValueError('PDF must have 1..5,000 pages')
        tree = {'id': identity('book', 'root'), 'kind': 'book',
                'title': document.get_metadata_value('Title') or path.stem, 'children': []}
        boundaries, warnings = defaultdict(list), []
        stack, entries, records = [], [], []
        for i, bookmark in enumerate(document.get_toc(max_depth=32)):
            if i >= 10000:
                raise ValueError('PDF exceeds 10,000 bookmarks')
            destination = bookmark.get_dest()
            page = destination.get_index() if destination else None
            mode, position = destination.get_view() if destination else (0, [])
            y = position[1] if mode == 1 and len(position) >= 2 else position[0] if mode == 3 and position else None
            node = {'id': identity('section', i), 'kind': 'section', 'title': bookmark.get_title(),
                    'toc_order': i, 'origin': 'pdf-bookmark', 'children': [],
                    'target': {'page': page + 1 if page is not None else None, 'view_mode': mode, 'view_position': position}}
            while stack and stack[-1][0] >= bookmark.level:
                stack.pop()
            parent = stack[-1][1] if stack else tree
            parent['children'].append(node)
            stack.append((bookmark.level, node))
            entries.append(node)
            if page is None or not 0 <= page < len(document):
                node['resolution'] = 'unresolved'
                warnings.append({'code': 'bookmark-target', 'title': node['title']})
            else:
                node['resolution'] = 'coordinate' if y is not None and y > 0 else 'page'
                boundaries[page].append((node, y))
        active = tree
        empty_pages, total_chars = [], 0
        for page_index in range(len(document)):
            with closing(document[page_index]) as page, closing(page.get_textpage()) as textpage:
                count = textpage.count_chars()
                total_chars += count
                if count > 1000000 or total_chars > 60000000:
                    raise ValueError('PDF exceeds the text extraction budget')
                full = textpage.get_text_range()
                if not full.strip():
                    empty_pages.append(page_index + 1)
                starts = []
                for node, y in boundaries[page_index]:
                    start = 0
                    if y is not None and y > 0:
                        start = count
                        for index in range(count):
                            char = textpage.get_text_range(index, 1)
                            if char.strip() and textpage.get_charbox(index)[3] <= y + 2:
                                start = index
                                break
                    node['target']['char_start'] = start
                    starts.append((start, node))
                starts.sort(key=lambda pair: (pair[0], pair[1]['toc_order']))
                spans, cursor = [], 0
                for end, node in starts + [(count, None)]:
                    if end > cursor:
                        text = textpage.get_text_range(cursor, end - cursor)
                        record = {'id': identity('passage', f'{page_index}:{cursor}:{end}'), 'kind': 'passage',
                                  'text': text, 'order': len(records),
                                  'locator': {'page': page_index + 1, 'char_start': cursor, 'char_count': end - cursor,
                                              'coordinate_system': 'PDFium native character order'}}
                        active['children'].append(record)
                        records.append(record)
                        spans.append(text)
                    if node is not None:
                        active = node
                    cursor = end
                if ''.join(spans) != full:
                    raise ValueError(f'Character segmentation changed native text on PDF page {page_index + 1}')
        # Order child sections and passages by their earliest owned source position.
        def order(node):
            if node['kind'] == 'passage':
                return (node['locator']['page'], node['locator']['char_start'])
            keyed = [(order(child), i, child) for i, child in enumerate(node['children'])]
            node['children'] = [child for _, _, child in sorted(keyed)]
            target = node.get('target', {})
            own = (target.get('page') or float('inf'), target.get('char_start', 0))
            return min([own, *(k for k, _, _ in keyed)])
        order(tree)
        if not entries:
            warnings.append({'code': 'page-fallback', 'detail': 'Native bookmark hierarchy is absent; passages retain physical page order.'})
        return {'schema_version': 1, 'extractor': VERSION,
                'source': {'path': str(relative), 'sha256': sha, 'format': 'pdf', 'pages': len(document)},
                'tree': tree, 'relations': [], 'assets': [], 'warnings': warnings,
                'coverage': {'pages': len(document), 'passages': len(records), 'toc_entries': len(entries),
                             'empty_text_pages': empty_pages, 'native_characters': total_chars,
                             'text': 'Exact native PDFium text; bookmark coordinates bound sections; OCR and visual layout interpretation are separate.'}}
