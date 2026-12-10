"""Extract one source-version tree from an EPUB, preserving native TOC targets."""

import argparse
import bisect
import hashlib
import io
import json
import os
import posixpath
import tempfile
from pathlib import Path
from urllib.parse import unquote, urlsplit
from zipfile import BadZipFile, ZipFile

from lxml import etree


VERSION = 'book-tree-1'
MAX_SOURCE_BYTES = 256 * 1024 * 1024
MAX_ARCHIVE_BYTES = 512 * 1024 * 1024
MAX_XML_BYTES = 16 * 1024 * 1024
MAX_MEMBERS = 20000
HEADINGS = {f'h{i}' for i in range(1, 7)}
BLOCKS = HEADINGS | {'p', 'div', 'section', 'article', 'aside', 'blockquote', 'ul', 'ol',
                     'li', 'table', 'pre', 'figure', 'figcaption', 'dl', 'dt', 'dd',
                     'header', 'footer', 'nav', 'main', 'address', 'hr', 'img', 'image'}
SKIP = {'script', 'style', 'noscript'}
CUES = {'For example,': 'illustrates', 'For instance,': 'illustrates',
        'In other words,': 'restates', 'However,': 'contrasts',
        'Nevertheless,': 'concedes', 'Therefore,': 'concludes_from'}


def tag(element):
    return etree.QName(element).localname if isinstance(element.tag, str) else ''


def identity(source_hash, kind, key):
    value = f'{VERSION}\0{source_hash}\0{kind}\0{key}'.encode()
    return f'{kind}-' + hashlib.sha256(value).hexdigest()[:32]


def member_target(base, href):
    url = urlsplit(href)
    if url.scheme or url.netloc or url.query:
        raise ValueError(f'Expected an archive-local link: {href!r}')
    path = unquote(url.path)
    if '\\' in path or path.startswith('/'):
        raise ValueError(f'Unsafe archive path: {href!r}')
    path = posixpath.normpath(posixpath.join(posixpath.dirname(base), path)) if path else base
    if path == '..' or path.startswith('../'):
        raise ValueError(f'Archive path escapes its root: {href!r}')
    return path, unquote(url.fragment)


def read_xml(archive, name):
    info = archive.getinfo(name)
    if info.file_size > MAX_XML_BYTES:
        raise ValueError(f'XML member exceeds {MAX_XML_BYTES} bytes: {name}')
    parser = etree.XMLParser(resolve_entities=False, no_network=True, load_dtd=False,
                             remove_comments=True, remove_pis=True)
    root = etree.fromstring(archive.read(name), parser)
    if any(isinstance(n, etree._Entity) for n in root.iter()):
        raise ValueError(f'Entity references require explicit preprocessing: {name}')
    return root


def child(element, name):
    return next((e for e in element if tag(e) == name), None)


def text_of(element):
    return ''.join(element.itertext()) if element is not None else ''


def package(archive):
    container = read_xml(archive, 'META-INF/container.xml')
    rootfile = next((e for e in container.iter() if tag(e) == 'rootfile'), None)
    if rootfile is None or not rootfile.get('full-path'):
        raise ValueError('EPUB container has no package path')
    opf_path, _ = member_target('', rootfile.get('full-path'))
    opf = read_xml(archive, opf_path)
    manifest_node, spine_node = child(opf, 'manifest'), child(opf, 'spine')
    if manifest_node is None or spine_node is None:
        raise ValueError('EPUB package needs a manifest and spine')
    manifest = {}
    for item in manifest_node:
        if tag(item) == 'item':
            key = item.get('id')
            if not key or key in manifest or not item.get('href'):
                raise ValueError('Invalid or repeated manifest ID')
            manifest[key] = dict(item.attrib)
            manifest[key]['member'] = member_target(opf_path, item.get('href'))[0]
    spine = []
    for itemref in spine_node:
        if tag(itemref) != 'itemref':
            continue
        item = manifest.get(itemref.get('idref'))
        if item is None or item.get('media-type') not in {'application/xhtml+xml', 'text/html'}:
            raise ValueError('Spine references a missing or unsupported content document')
        if item['member'] in spine:
            raise ValueError('Repeated spine document requires explicit occurrence handling')
        spine.append(item['member'])
    if not spine:
        raise ValueError('EPUB spine is empty')
    titles = [text_of(e) for e in opf.iter() if tag(e) == 'title']
    nav = next((m for m in manifest.values() if 'nav' in m.get('properties', '').split()), None)
    ncx = manifest.get(spine_node.get('toc'))
    if ncx is None:
        ncx = next((m for m in manifest.values() if m.get('media-type') == 'application/x-dtbncx+xml'), None)
    return titles[0] if titles else '', spine, nav, ncx


def toc_entries(archive, nav, ncx):
    """Return the publisher's ordered nesting; targets remain unresolved here."""
    def nav_list(ol, member):
        result = []
        for li in ol:
            if tag(li) != 'li':
                continue
            label = next((e for e in li if tag(e) in {'a', 'span'}), None)
            sub = child(li, 'ol')
            href = label.get('href') if label is not None else None
            result.append({'title': text_of(label).strip(), 'href': href, 'base': member,
                           'children': nav_list(sub, member) if sub is not None else []})
        return result

    def ncx_list(parent, member):
        result = []
        for point in parent:
            if tag(point) != 'navPoint':
                continue
            content = child(point, 'content')
            result.append({'title': text_of(child(point, 'navLabel')).strip(),
                           'href': content.get('src') if content is not None else None,
                           'base': member, 'children': ncx_list(point, member)})
        return result

    if nav:
        root = read_xml(archive, nav['member'])
        toc = next((e for e in root.iter() if tag(e) == 'nav' and
                    'toc' in e.get('{http://www.idpf.org/2007/ops}type', '').split()), None)
        ol = child(toc, 'ol') if toc is not None else None
        if ol is not None:
            entries = nav_list(ol, nav['member'])
            if entries:
                return entries, 'epub3-nav'
    if ncx:
        root = read_xml(archive, ncx['member'])
        navmap = next((e for e in root.iter() if tag(e) == 'navMap'), None)
        if navmap is not None:
            entries = ncx_list(navmap, ncx['member'])
            if entries:
                return entries, 'epub2-ncx'
    return [], 'heading'


def document_passages(root, member, source_hash, start, warnings):
    """Partition body text slots once, retaining source order and XML locators."""
    body = next((e for e in root.iter() if tag(e) == 'body'), None)
    if body is None:
        raise ValueError(f'Content document has no body: {member}')
    paths = {root: '/*[1]'}
    for parent in root.iter():
        for index, element in enumerate(parent, 1):
            paths[element] = f'{paths[parent]}/*[{index}]'
    namespaces = {}
    records, anchors, assets = [], {}, []
    # Cache subtree block presence so nested containers are visited in linear work.
    contains_block = {}
    for e in reversed(list(body.iter())):
        contains_block[e] = any(tag(c) in BLOCKS or contains_block[c] for c in e)

    def mark(e, position):
        anchor = e.get('id') or e.get('{http://www.w3.org/XML/1998/namespace}id')
        if anchor:
            if anchor in anchors:
                warnings.append({'code': 'duplicate_anchor', 'member': member, 'fragment': anchor})
                anchors[anchor] = None
            else:
                anchors[anchor] = position
        if tag(e) in {'img', 'image'}:
            assets.append({'member': member, 'xpath': paths[e],
                           'src': e.get('src') or e.get('{http://www.w3.org/1999/xlink}href') or e.get('href'),
                           'alt': e.get('alt')})

    def slot(e, field):
        value = getattr(e, field)
        return [(value, {'xpath': paths[e], 'field': field})] if value else []

    def inline(e, position):
        mark(e, position)
        if tag(e) in SKIP:
            return []
        result = slot(e, 'text')
        for c in e:
            result.extend(inline(c, position))
            result.extend(slot(c, 'tail'))
        return result

    def emit(e, slots, segment):
        text = ''.join(value for value, _ in slots)
        images = []
        if tag(e) in {'table', 'pre'} or not contains_block[e]:
            images = [{'src': n.get('src') or n.get('{http://www.w3.org/1999/xlink}href') or n.get('href'),
                       'alt': n.get('alt')} for n in e.iter() if tag(n) in {'img', 'image'}]
        if not text.strip() and not images:
            return
        xpath = paths[e]
        kind = tag(e)
        item = {'id': identity(source_hash, 'passage', f'{member}:{xpath}:{segment}'),
                'kind': 'passage', 'element': kind, 'text': text, 'order': start + len(records),
                'locator': {'member': member, 'xpath': xpath, 'segment': segment,
                            'namespaces': namespaces, 'text_slots': [s for _, s in slots]}}
        if images:
            item['images'] = images
        if kind in HEADINGS:
            item['heading_level'] = int(kind[1])
        if kind == 'table':
            item['table_rows'] = [[text_of(cell) for cell in row if tag(cell) in {'td', 'th'}]
                                  for row in e.iter() if tag(row) == 'tr']
        records.append(item)

    def visit(e):
        if tag(e) in SKIP:
            return
        if tag(e) in {'table', 'pre'} or not contains_block[e]:
            emit(e, inline(e, start + len(records)), 0)
            return
        mark(e, start + len(records))
        pending = slot(e, 'text')
        segment = 0
        for c in e:
            if tag(c) in BLOCKS or contains_block[c]:
                emit(e, pending, segment)
                segment += 1
                pending = []
                visit(c)
            else:
                pending.extend(inline(c, start + len(records)))
            pending.extend(slot(c, 'tail'))
        emit(e, pending, segment)

    visit(body)
    anchors[''] = start if records else None
    return records, anchors, assets


def attach(parent, node):
    node['parent_id'] = parent['id']
    parent['children'].append(node)


def build_tree(title, source_hash, records, anchors, entries, structure, warnings):
    book = {'id': identity(source_hash, 'book', ''), 'kind': 'book', 'title': title, 'children': []}
    targets = {}
    toc_count = 0

    def section(parent, title, key, source, locator=None):
        node = {'id': identity(source_hash, 'section', key), 'kind': 'section',
                'title': title, 'structure_source': source, 'children': []}
        if locator is not None:
            node['locator'] = locator
        attach(parent, node)
        return node

    def add_entries(parent, values, prefix='toc'):
        nonlocal toc_count
        for i, entry in enumerate(values):
            key = f'{prefix}/{i}'
            node = section(parent, entry['title'], key, structure)
            node['toc_order'] = toc_count
            toc_count += 1
            node['target_status'] = 'group'
            if entry['href'] is not None:
                try:
                    member, fragment = member_target(entry['base'], entry['href'])
                    node['locator'] = {'member': member, 'fragment': fragment}
                    position = anchors.get(member, {}).get(fragment)
                except ValueError:
                    position = None
                    node['locator'] = {'href': entry['href'], 'base': entry['base']}
                node['target_status'] = 'resolved' if position is not None else 'unresolved'
                if position is None:
                    warnings.append({'code': 'toc_target_unresolved', 'section_id': node['id'],
                                     'locator': node['locator']})
                else:
                    node['start_order'] = position
                    targets.setdefault(member, []).append((position, node['toc_order'], node))
            add_entries(node, entry['children'], key)

    add_entries(book, entries)
    if not entries:
        warnings.append({'code': 'toc_missing', 'detail': 'Sections follow source heading levels.'})
    ordered_targets = {m: sorted(values, key=lambda x: (x[0], x[1])) for m, values in targets.items()}
    target_positions = {m: [v[0] for v in values] for m, values in ordered_targets.items()}
    fallback = {}
    stack = []
    previous_member = None
    for record in records:
        member = record['locator']['member']
        if member != previous_member:
            stack = []
            previous_member = member
        if not entries and 'heading_level' in record:
            level = record['heading_level']
            while stack and stack[-1][0] >= level:
                stack.pop()
            parent = stack[-1][1] if stack else book
            node = section(parent, record['text'].strip(), record['id'], 'heading', record['locator'])
            node['start_order'] = record['order']
            stack.append((level, node))
        if not entries and stack:
            parent = stack[-1][1]
        else:
            idx = bisect.bisect_right(target_positions.get(member, []), record['order']) - 1
            if idx >= 0:
                parent = ordered_targets[member][idx][2]
            else:
                if member not in fallback:
                    fallback[member] = section(book, f'Unlisted content: {member}', member, 'source-member')
                    fallback[member]['start_order'] = record['order']
                parent = fallback[member]
        attach(parent, record)

    def order_children(node):
        if node['kind'] == 'passage':
            return node['order']
        for c in node['children']:
            c['_sort_order'] = order_children(c)
        node['children'].sort(key=lambda c: c['_sort_order'])
        minimum = min((c.pop('_sort_order') for c in node['children']), default=float('inf'))
        return min(minimum, node.get('start_order', float('inf')))

    order_children(book)
    return book, toc_count


def discourse_candidates(records):
    """Cue-based hypotheses only; adjacency supplies a reviewable target."""
    result = []
    previous = None
    for record in records:
        if record['element'] not in {'p', 'div', 'blockquote'}:
            previous = None
            continue
        if previous and previous['parent_id'] == record['parent_id'] and \
                previous['locator']['member'] == record['locator']['member']:
            text = record['text'].lstrip()
            for cue, relation in CUES.items():
                if text.casefold().startswith(cue.casefold()):
                    result.append({'from_id': record['id'], 'to_id': previous['id'],
                                   'relation': relation, 'status': 'candidate',
                                   'method': 'explicit-cue-v1', 'cue': text[:len(cue)]})
                    break
        previous = record
    return result


def extract_book(source_root, relative_path):
    root = Path(source_root).resolve()
    relative = Path(relative_path)
    path = (root / relative).resolve()
    if relative.is_absolute() or not path.is_relative_to(root):
        raise ValueError('Source path must stay within the configured root')
    if path.suffix.lower() != '.epub':
        raise ValueError('This extraction slice accepts EPUB books')
    with path.open('rb') as source:
        data = source.read(MAX_SOURCE_BYTES + 1)
    if len(data) > MAX_SOURCE_BYTES:
        raise ValueError('Source exceeds the size limit')
    source_hash = hashlib.sha256(data).hexdigest()
    warnings, records, anchors, assets = [], [], {}, []
    try:
        with ZipFile(io.BytesIO(data)) as archive:
            members = archive.infolist()
            if len(members) > MAX_MEMBERS or sum(m.file_size for m in members) > MAX_ARCHIVE_BYTES:
                raise ValueError('EPUB archive exceeds extraction limits')
            if len({m.filename for m in members}) != len(members):
                raise ValueError('EPUB archive has duplicate member names')
            title, spine, nav, ncx = package(archive)
            entries, structure = toc_entries(archive, nav, ncx)
            for member in spine:
                parsed = read_xml(archive, member)
                batch, links, images = document_passages(parsed, member, source_hash, len(records), warnings)
                records.extend(batch)
                anchors[member] = links
                assets.extend(images)
            # End-of-file anchors cannot resolve to the next document's first passage.
            counts = {}
            for r in records:
                counts.setdefault(r['locator']['member'], set()).add(r['order'])
            for member, links in anchors.items():
                for fragment, position in links.items():
                    if position not in counts.get(member, set()):
                        links[fragment] = None
    except (BadZipFile, KeyError, etree.XMLSyntaxError, RecursionError) as error:
        raise ValueError(f'Invalid EPUB: {error}') from error
    tree, toc_count = build_tree(title or path.stem, source_hash, records, anchors, entries, structure, warnings)
    return {'schema_version': 1, 'extractor': VERSION,
            'source': {'path': str(relative), 'sha256': source_hash, 'format': 'epub', 'spine': spine},
            'tree': tree, 'relations': discourse_candidates(records), 'assets': assets,
            'coverage': {'spine_documents': len(spine), 'passages': len(records), 'toc_entries': toc_count,
                         'discourse': 'explicit-cue candidates; full discourse parsing pending'},
            'warnings': warnings}


def extract_docling(source_root, relative_path, document_path, *, uri=None):
    """Adapt a Docling export through its SDK, retaining item and page provenance."""
    from importlib.metadata import version
    from docling_core.types.doc import DoclingDocument, DocumentOrigin, TextItem, TableItem, PictureItem, SectionHeaderItem

    root, relative = Path(source_root).resolve(), Path(relative_path)
    path = (root / relative).resolve()
    if relative.is_absolute() or not path.is_relative_to(root):
        raise ValueError('Document source must stay within the configured root')
    with path.open('rb') as stream: data = stream.read(MAX_SOURCE_BYTES + 1)
    if len(data) > MAX_SOURCE_BYTES: raise ValueError('Document exceeds the source byte budget')
    sha = hashlib.sha256(data).hexdigest()
    with Path(document_path).open('rb') as stream: raw = stream.read(100 * 1024 * 1024 + 1)
    if len(raw) > 100 * 1024 * 1024: raise ValueError('Docling JSON exceeds 100 MiB')
    doc = DoclingDocument.model_validate_json(raw)
    if doc.origin is None or doc.origin.filename != path.name or doc.origin.binary_hash != DocumentOrigin(
            filename=path.name, binary_hash=sha, mimetype=doc.origin.mimetype).binary_hash:
        raise ValueError('Docling origin must match the native source bytes and filename')
    export_sha = hashlib.sha256(raw).hexdigest()
    extractor = 'docling-tree-1/core-' + version('docling-core')
    def ident(kind, key):
        return kind + '-' + hashlib.sha256(f'{extractor}:{sha}:{export_sha}:{key}'.encode()).hexdigest()[:32]
    tree = {'id': ident('book', 'root'), 'kind': 'book', 'title': doc.name, 'children': []}
    stack, seen, assets, warnings = [], set(), [], []
    ordinal, characters = 0, 0
    try:
        for item, _ in doc.iterate_items(traverse_pictures=True):
            if item.self_ref in seen or len(seen) >= 20000: raise ValueError('Repeated or excessive Docling items')
            seen.add(item.self_ref)
            prov = [p.model_dump(mode='json') for p in item.prov]
            if isinstance(item, SectionHeaderItem):
                if item.level > 32: raise ValueError('Docling heading depth exceeds 32')
                while stack and stack[-1][0] >= item.level: stack.pop()
                section = {'id': ident('section', item.self_ref), 'kind': 'section', 'title': item.text,
                           'origin': 'docling-heading', 'target': {'item': item.self_ref, 'provenance': prov}, 'children': []}
                (stack[-1][1] if stack else tree)['children'].append(section)
                stack.append((item.level, section))
            if isinstance(item, PictureItem):
                assets.append({'item': item.self_ref, 'provenance': prov, 'source': str(relative)})
                warnings.append({'code': 'visual-review', 'item': item.self_ref, 'provenance': prov})
                continue
            if isinstance(item, TextItem):
                content, representation = item.text, 'docling-text'
            elif isinstance(item, TableItem):
                content, representation = item.export_to_markdown(doc=doc), 'docling-table-markdown'
                warnings.append({'code': 'table-layout-review', 'item': item.self_ref, 'provenance': prov})
            else:
                raise ValueError('Unsupported Docling item: ' + item.self_ref)
            characters += len(content)
            if characters > 60000000: raise ValueError('Docling text exceeds 60 million characters')
            for start in range(0, len(content), 8000):
                end = min(start + 8000, len(content))
                passage = {'id': ident('passage', f'{item.self_ref}:{start}'), 'kind': 'passage',
                    'text': content[start:end], 'order': ordinal, 'locator': {
                        'item': item.self_ref, 'provenance': prov, 'start': start, 'end': end,
                        'representation': representation, 'requires_visual_review': isinstance(item, TableItem)}}
                (stack[-1][1] if stack else tree)['children'].append(passage)
                ordinal += 1
    except RecursionError as error:
        raise ValueError('Docling hierarchy exceeds the traversal budget') from error
    if not ordinal: raise ValueError('Docling export contains no body text')
    return {'schema_version': 1, 'extractor': extractor,
        'source': {'path': str(relative), 'sha256': sha, 'format': doc.origin.mimetype,
                   'uri': uri or (str(doc.origin.uri) if doc.origin.uri else None),
                   'docling_json_sha256': export_sha, 'docling_schema': doc.version,
                   'origin': doc.origin.model_dump(mode='json')},
        'tree': tree, 'relations': [], 'assets': assets, 'warnings': warnings,
        'coverage': {'pages': len(doc.pages), 'passages': ordinal, 'items': len(seen),
                     'text': 'Docling body text and table serialization; original JSON retains furniture and layout. Tables and pictures require visual review.'}}


def save_tree(book, destination):
    """Commit a complete export, leaving the prior file intact on failure."""
    path = Path(destination)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent,
                                         prefix=f'.{path.name}.', suffix='.tmp', delete=False) as stream:
            temporary = Path(stream.name)
            json.dump(book, stream, ensure_ascii=False, indent=2, allow_nan=False)
            stream.write('\n')
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
