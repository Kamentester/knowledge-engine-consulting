from contextlib import closing
import tempfile
import unittest
from pathlib import Path

import pypdfium2 as pdfium



def fixture_pdf(path, outline=True, empty_cover=False):
    stream = b'BT /F1 12 Tf 50 700 Td (First section.) Tj 0 -200 Td (Second section.) Tj ET'
    objects = [b'<< /Type /Catalog /Pages 2 0 R' + (b' /Outlines 6 0 R' if outline else b'') + b' >>',
               b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
               b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
               b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
               b'<< /Length ' + str(len(stream)).encode() + b' >>\nstream\n' + stream + b'\nendstream',
               b'<< /Type /Outlines /First 7 0 R /Last 7 0 R /Count 2 >>',
               b'<< /Title (Chapter) /Parent 6 0 R /First 8 0 R /Last 8 0 R /Count 1 /Dest [3 0 R /XYZ 0 750 0] >>',
               b'<< /Title (Subsection) /Parent 7 0 R /Dest [3 0 R /XYZ 0 520 0] >>']
    if empty_cover:
        objects[5] = b'<< /Type /Outlines /First 9 0 R /Last 7 0 R /Count 3 >>'
        objects.append(b'<< /Title (Cover) /Parent 6 0 R /Next 7 0 R /Dest [3 0 R /XYZ 0 750 0] >>')
    data = b'%PDF-1.4\n'
    offsets = [0]
    for i, obj in enumerate(objects, 1):
        offsets.append(len(data))
        data += str(i).encode() + b' 0 obj\n' + obj + b'\nendobj\n'
    start = len(data)
    data += f'xref\n0 {len(objects)+1}\n0000000000 65535 f \n'.encode()
    data += b''.join(f'{o:010d} 00000 n \n'.encode() for o in offsets[1:])
    data += f'trailer\n<< /Size {len(objects)+1} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF'.encode()
    path.write_bytes(data)


def nodes(tree):
    yield tree
    for child in tree.get('children', []):
        yield from nodes(child)

