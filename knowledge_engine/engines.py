"""Local Book Tree readers. Output is evidence for review, never a memory write."""
import argparse
from collections import defaultdict
from contextlib import closing
from hashlib import file_digest, sha256
from importlib.metadata import version
import json
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory

import pypdfium2 as pdfium
from pdfminer.high_level import extract_pages
from pdfminer.layout import LTTextBox, LTFigure, LTImage
from PIL import Image as Raster
from unstructured.chunking.title import chunk_by_title
from unstructured.documents.elements import (Title, NarrativeText, FigureCaption,
    ListItem, Table, ElementMetadata)

MAX_RENDER_SIDE = 1600


def parse_source(path, pdf):
    from .book_tree import extract_book
    from .pdf_tree import extract_pdf
    return (extract_pdf if pdf else extract_book)(path.parent, path.name)


def leaves(node, trail=()):
    if node['kind'] == 'passage':
        yield node, trail
    else:
        for item in node['children']:
            yield from leaves(item, trail + (node['id'],))


def selection(spec, count):
    pages = set()
    for token in spec.split(','):
        if not re.fullmatch(r'[0-9]+(?:-[0-9]+)?', token):
            raise ValueError('Expected physical PDF pages, e.g. 4,8-12')
        bounds = list(map(int, token.split('-')))
        if not 1 <= bounds[0] <= bounds[-1] <= count:
            raise ValueError('Page range outside document or reversed')
        pages.update(range(bounds[0], bounds[-1] + 1))
    return pages


def element(p, parent):
    tag = p.get('element', '')
    kind = {'li': ListItem, 'table': Table, 'figcaption': FigureCaption}.get(tag, NarrativeText)
    if 'heading_level' in p or tag in ('h1','h2','h3','h4','h5','h6'):
        kind = Title
    return kind(p['text'], element_id=p['id'], metadata=ElementMetadata(
        parent_id=parent, page_number=p['locator'].get('page')))


def chunks(group, trail):
    if not group:
        return
    for item in chunk_by_title(group, max_characters=2400, new_after_n_chars=1700,
                               combine_text_under_n_chars=0, include_orig_elements=True):
        refs = [e.id for e in (item.metadata.orig_elements or ())]
        if not refs:
            raise ValueError('Missing chunk provenance')
        yield {'kind': item.category, 'sections': trail, 'passages': refs, 'text': item.text}


def textual(records):
    group, current = [], None
    for p, trail in records:
        if current != trail:
            yield from chunks(group, current)
            group, current = [], trail
        if p['text'].strip():
            group.append(element(p, trail[-1]))
    yield from chunks(group, current)


def blocks(layout):
    # Coordinates refer to PDFMiner's displayed media box, top left, normalised.
    def descend(container):
        for obj in container:
            if isinstance(obj, (LTTextBox, LTImage, LTFigure)):
                yield obj
            if isinstance(obj, LTFigure):
                yield from descend(obj)
    for obj in descend(layout):
        text = obj.get_text().strip() if isinstance(obj, LTTextBox) else ''
        x,y,u,v = obj.bbox
        box = [x/layout.width, 1-v/layout.height, u/layout.width, 1-y/layout.height]
        kind = 'Image' if isinstance(obj, LTImage) else 'Figure' if isinstance(obj, LTFigure) else 'Text'
        if text and re.match(r'^(fig(?:ure)?\.?|table|plate)\s*\d',text,re.I):
            kind = 'CaptionCandidate'
        if kind == 'Text' and (not text or not any(c.isalnum() for c in text)):
            continue
        yield {'kind':kind, 'bounds':[round(n,6) for n in box], 'text':text}


def column_links(found):
    # A short label between two longer blocks can annotate a demonstration.
    for label in found:
        if not (3 <= len(label['text']) <= 65 and label['text'].isupper()):
            continue
        x,y,u,v = label['bounds']
        above, below = [], []
        for b in found:
            l,t,r,bottom = b['bounds']
            if len(b['text']) < 45 or abs(l-x) > .06 or r <= x:
                continue
            if 0 <= y-bottom < .22:
                above.append((y-bottom,b['id']))
            if 0 <= t-v < .08:
                below.append((t-v,b['id']))
        if above and below:
            yield {'label':label['id'], 'example':min(above)[1], 'explanation':min(below)[1],
                   'basis':'aligned blocks above and below label','status':'candidate'}

def visual_links(found):
    links = list(column_links(found))
    for b in found:
        if b['kind'] != 'CaptionCandidate':
            continue
        candidates = [a for a in found if a['kind'] in ('Image','Figure')]
        if candidates:
            def distance(a):
                l,t,r,bottom = a['bounds']; x,y,u,v = b['bounds']
                return max(l-u,x-r,0)**2+max(t-v,y-bottom,0)**2
            links.append({'caption':b['id'],'figure':min(candidates,key=distance)['id'],
                          'status':'candidate','basis':'nearest bounding box'})
    return links


def visual(path, pages, index, folder, first_left):
    if not pages:
        return []
    pairs = defaultdict(list)
    with pdfium.PdfDocument(path) as doc:
        layouts = extract_pages(path, page_numbers=sorted(n-1 for n in pages), caching=False)
        for n, layout in zip(sorted(pages), layouts, strict=True):
            with closing(doc[n-1]) as page:
                w,h = page.get_size()
                if not 0 < min(w,h) or max(w,h) > 20000:
                    raise ValueError('Invalid page dimensions')
                with closing(page.render(scale=min(2, MAX_RENDER_SIDE/max(w,h)))) as bitmap:
                    image = bitmap.to_pil().convert('RGB')
                    image.save(folder / f'p{n}.png')
                crop = page.get_bbox() != page.get_mediabox()
            found = list(blocks(layout))
            for i, b in enumerate(found):
                b['id'] = f'p{n}:b{i}'
            flags = ['check-reading-order-and-pairing']
            if not any(b['text'] for b in found):
                flags.append('image-only-or-unreadable: visual review required')
            if crop or abs(layout.width/layout.height - w/h) > .005:
                flags.append('verify-crop-before-overlay')
            links = visual_links(found)
            left = n if n % 2 == first_left else n-1
            pairs[left].append({'page':n, 'render':f'p{n}.png','source':index[n],
                                'blocks':found,'links':links,'review':flags})
    result = []
    for left, group in sorted(pairs.items()):
        spread = {'pages':group, 'pairing':'physical parity; verify against printed folios'}
        if len(group) == 2:
            with Raster.open(folder/group[0]['render']) as a, Raster.open(folder/group[1]['render']) as b:
                canvas = Raster.new('RGB',(a.width+b.width,max(a.height,b.height)),(45,)*3)
                canvas.paste(a); canvas.paste(b,(a.width,0))
                spread['render'] = f'spread-{left}.png'
                canvas.save(folder/spread['render'])
        result.append(spread)
    return result


def reading_scope(path, pdf, mode, pages, visual_pages):
    if not pdf and path.suffix.lower() != '.epub':
        raise ValueError('Expected a PDF or EPUB')
    if not pdf and (pages or visual_pages or mode=='visual'):
        raise ValueError('Visual spreads require a fixed-page PDF. EPUB text mode retains image references.')
    if mode not in ('text','visual') or (mode=='visual' and visual_pages):
        raise ValueError('Use text --visual-pages for mixed reading')
    book = parse_source(path, pdf)
    count = book['source'].get('pages',0)
    selected = selection(pages,count) if pages else set(range(1,count+1))
    pictures = selected if mode=='visual' else selection(visual_pages,count) if visual_pages else set()
    if not pictures <= selected or len(pictures)>100:
        raise ValueError('Choose at most 100 visual pages inside the selected range per run')
    return book, selected, pictures


def build(source, mode, output, pages=None, visual_pages=None, first_left=0):
    path = Path(source).resolve(strict=True)
    target = Path(output).absolute()
    if target.exists() or target.is_symlink():
        raise FileExistsError(target)
    pdf = path.suffix.lower() == '.pdf'
    book, selected, pictures = reading_scope(path, pdf, mode, pages, visual_pages)
    records = sorted(((p,t) for p,t in leaves(book['tree']) if not pdf or p['locator']['page'] in selected),
                     key=lambda pair:pair[0]['order'])
    index = defaultdict(list)
    for p,t in records:
        if pdf:
            index[p['locator']['page']].append({'passage':p['id'],'sections':t})
    if not records and not pictures:
        raise ValueError('No text passages; inspect a visual page range')
    with TemporaryDirectory(dir=target.parent) as work:
        folder=Path(work)/'bundle'; folder.mkdir(mode=0o700)
        review={'schema':'book-review/1','source':book['source'],'mode':mode,
                'scope':'Full native tree; selection applies to reading units and renders.',
                'pages':sorted(selected),'unstructured':version('unstructured'),
                'chunks':list(textual(records)), 'coordinates':'normalised media box, top left',
                'spreads':visual(path,pictures,index,folder,first_left),
                'status':'unreviewed','missing_text_pages':sorted(n for n in selected if not index[n])}
        if not review['chunks'] and not pictures:
            raise ValueError('No readable text')
        with path.open('rb') as f:
            if file_digest(f,'sha256').hexdigest()!=book['source']['sha256']:
                raise ValueError('Source changed during extraction')
        for name, value in [('tree',book),('review',review)]:
            (folder/f'{name}.json').write_text(json.dumps(value,ensure_ascii=False,allow_nan=False),encoding='utf-8')
        if target.exists() or target.is_symlink():
            raise FileExistsError(target)
        hashes = {p.name: digest_file(p) for p in folder.iterdir()}
        (folder/'manifest.json').write_text(json.dumps(hashes, sort_keys=True), encoding='utf-8')
        folder.rename(target)
    return review


def digest_file(path):
    with path.open('rb') as stream:
        return file_digest(stream, 'sha256').hexdigest()


def checked_bundle(folder):
    # Local checksums detect accidental edits. The extraction directory must be trusted.
    manifest = folder / 'manifest.json'
    if not manifest.is_file() or manifest.is_symlink():
        raise ValueError('Missing manifest; rebuild the reading bundle')
    hashes = json.loads(manifest.read_bytes())
    def checked_json(name):
        path = folder / name
        if path.is_symlink() or not path.is_file():
            raise ValueError(f'Evidence changed: {name}')
        data = path.read_bytes()
        if not isinstance(hashes, dict) or hashes.get(name) != sha256(data).hexdigest():
            raise ValueError(f'Evidence changed: {name}')
        return json.loads(data)

    tree = checked_json('tree.json')
    review = checked_json('review.json')
    for spread in review['spreads']:
        for entry in [spread, *spread['pages']]:
            if 'render' not in entry:
                continue
            name = entry['render']
            if not re.fullmatch(r'(?:p|spread-)[0-9]+\.png', name):
                raise ValueError('Invalid render name')
            path = folder / name
            if path.is_symlink() or not path.is_file() or digest_file(path) != hashes.get(name):
                raise ValueError(f'Evidence changed: {name}')
    return tree, review

def propose(argv):
    parser = argparse.ArgumentParser(description='Create a review-only knowledge and workflow candidate on stdout.')
    parser.add_argument('bundle',type=Path)
    parser.add_argument('--evidence',action='append',required=True,help='passage or visual block ID; repeat to link supporting evidence')
    for field in ('principle','condition','action','check','exception'):
        parser.add_argument('--'+field,required=True)
    args=parser.parse_args(argv)
    try:
        tree, review = checked_bundle(args.bundle)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    if tree['source'] != review['source']:
        parser.error('Source mismatch')
    refs=set(args.evidence)
    evidence={}
    for p,_ in leaves(tree['tree']):
        if p['id'] in refs and (not review['pages'] or p['locator'].get('page') in review['pages']):
            evidence[p['id']]={'locator':p['locator'],'text':p['text']}
    for spread in review['spreads']:
        for page in spread['pages']:
            for block in page['blocks']:
                if block['id'] in refs:
                    evidence[block['id']]={'page':page['page'],'render':page['render'],**block}
    if refs!=set(evidence):
        parser.error('Evidence outside this reading selection')
    fields={k:getattr(args,k).strip() for k in ('principle','condition','action','check','exception')}
    if not all(fields.values()):
        parser.error('All review fields need content')
    print(json.dumps({'schema':'book-proposal/1','status':'pending-review','source':tree['source'],
                      'evidence':evidence,'interpretation':fields},ensure_ascii=False))

def main():
    if sys.argv[1:2]==['propose']:
        return propose(sys.argv[2:])
    parser=argparse.ArgumentParser(description=__doc__, epilog='Use book-tree propose --help to attach a principle and a workflow check to source evidence.')
    parser.add_argument('mode',choices=['text','visual'])
    parser.add_argument('source',type=Path,help='EPUB or PDF for text; PDF for page layouts')
    parser.add_argument('output',type=Path,help='new private directory for full tree, review JSON and renders')
    parser.add_argument('--pages',help='physical PDF page range for review, e.g. 118-119,237')
    parser.add_argument('--visual-pages',help='add visual reading to text mode on these PDF pages')
    parser.add_argument('--left',choices=['odd','even'],default='even',help='physical left page parity')
    args=parser.parse_args()
    try:
        result=build(args.source,args.mode,args.output,args.pages,args.visual_pages,int(args.left=='odd'))
    except (OSError,ValueError) as exc:
        parser.error(str(exc))
    print(json.dumps({'review':str(args.output/'review.json'),'chunks':len(result['chunks']),
                      'spreads':len(result['spreads']),'status':result['status']}))

if __name__=='__main__':
    main()