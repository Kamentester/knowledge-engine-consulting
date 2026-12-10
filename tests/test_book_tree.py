import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZIP_DEFLATED, ZipFile

from lxml import etree


XHTML = 'http://www.w3.org/1999/xhtml'


def make_book(path, *, ncx=False, nav=True, broken=False, changed=False):
    """Small authored book with independently specified chapter and passage order."""
    entries = {
        'mimetype': 'application/epub+zip',
        'META-INF/container.xml': '''<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
          <rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>''',
        'OPS/front.xhtml': f'<html xmlns="{XHTML}"><body><p>Preface outside the TOC.</p></body></html>',
        'OPS/one.xhtml': f'''<html xmlns="{XHTML}"><body>
          <h1 id="c1">Decisions</h1><p id="claim">Organisations may delay investment.</p>
          <p>For example, company A postponed expansion.</p>
          <section id="s1"><h2>Evidence</h2><p>However, sequence alone does not prove causation.</p>
          <table><tr><th>Year</th><th>Action</th></tr><tr><td>2024</td><td>Delayed</td></tr></table></section>
          <p>Inline <em>qualifications</em> matter.</p>
          <ul><li>First item<ul><li>Nested item</li></ul>Tail after nested list.</li></ul>
          <div>Loose container text.</div></body></html>''',
        'OPS/two.xhtml': f'''<html xmlns="{XHTML}"><body><h1 id="c2">Decisions</h1>
          <p>{'A revised definition.' if changed else 'A different definition.'}</p>
          <h3 id="end">Closing</h3><p>End of the book.</p></body></html>''',
    }
    target = 'missing' if broken else 's1'
    if ncx:
        nav_file = 'toc.ncx'
        nav_item = '<item id="toc" href="toc.ncx" media-type="application/x-dtbncx+xml"/>'
        entries['OPS/toc.ncx'] = f'''<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>
          <navPoint id="a"><navLabel><text>Decisions</text></navLabel><content src="one.xhtml#c1"/>
            <navPoint id="b"><navLabel><text>Evidence</text></navLabel><content src="one.xhtml#{target}"/></navPoint>
          </navPoint><navPoint id="c"><navLabel><text>Decisions</text></navLabel><content src="two.xhtml#c2"/></navPoint>
          </navMap></ncx>'''
    else:
        nav_file = 'nav.xhtml'
        nav_item = '<item id="toc" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>'
        entries['OPS/nav.xhtml'] = f'''<html xmlns="{XHTML}" xmlns:epub="http://www.idpf.org/2007/ops"><body>
          <nav epub:type="toc"><ol><li><span>Part I</span><ol>
          <li><a href="one.xhtml#c1">Decisions</a><ol><li><a href="one.xhtml#{target}">Evidence</a></li></ol></li>
          <li><a href="two.xhtml#c2">Decisions</a></li></ol></li></ol></nav></body></html>'''
    if not nav:
        del entries['OPS/' + nav_file]
    entries['OPS/book.opf'] = f'''<package xmlns="http://www.idpf.org/2007/opf" version="{'2.0' if ncx else '3.0'}">
      <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>A Book of Decisions</dc:title></metadata>
      <manifest>{nav_item if nav else ''}
      <item id="f" href="front.xhtml" media-type="application/xhtml+xml"/>
      <item id="a" href="one.xhtml" media-type="application/xhtml+xml"/>
      <item id="b" href="two.xhtml" media-type="application/xhtml+xml"/>
      </manifest><spine toc="toc"><itemref idref="f"/><itemref idref="a"/><itemref idref="b"/></spine></package>'''
    with ZipFile(path, 'w', ZIP_DEFLATED) as archive:
        for name, text in entries.items():
            archive.writestr(name, text)
    return entries


def walk(node):
    yield node
    for child in node.get('children', []):
        yield from walk(child)


def passages(book):
    return sorted((n for n in walk(book['tree']) if n['kind'] == 'passage'), key=lambda n: n['order'])

