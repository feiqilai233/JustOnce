import base64
from io import BytesIO
from pathlib import Path
import unittest
from zipfile import ZipFile

import universal
from formfill import FormError


class PublicExamples(unittest.TestCase):
    def payload(self, kind):
        source = Path('examples', 'template.' + kind).read_bytes()
        return dict(kind=kind, raw=base64.b64encode(source).decode('ascii'))

    def test_review_required(self):
        with self.assertRaises(FormError):
            universal.fill(self.payload('docx'), True)

    def test_round_trip(self):
        for kind in ('docx', 'xlsx'):
            with self.subTest(kind=kind):
                payload = self.payload(kind)
                fields = universal.fill(payload, False)['fields']
                self.assertGreaterEqual(len(fields), 3)
                payload.update(reviewed=True, values={fields[0]['id']: 'JUSTONCE_TEST'})
                with ZipFile(BytesIO(universal.fill(payload, True))) as result:
                    self.assertIsNone(result.testzip())
                    self.assertTrue(any(b'JUSTONCE_TEST' in result.read(name)
                                        for name in result.namelist()))

class ProofSearch(unittest.TestCase):
    def test_find_and_circle_on_second_page(self):
        import pymupdf
        import proofreader
        with pymupdf.open() as document:
            document.new_page()
            document.new_page().insert_text((220,655),'Example Person')
            source = document.tobytes()
        payload = dict(raw=base64.b64encode(source).decode(),kind='pdf',name='ExamplePerson',page=1,scanOnly=True)
        result = proofreader.handle(payload,False,'')
        self.assertEqual(result['page'],2)
        self.assertGreater(result['box'][1],.6)
        payload.update(page=2,box=result['box'],reviewed=True)
        with pymupdf.open(stream=proofreader.handle(payload,True,''),filetype='pdf') as marked:
            self.assertEqual(len(marked),2)
            self.assertFalse(marked[0].get_drawings())
            self.assertEqual(marked[1].get_drawings()[-1]['color'],(1,0,0))

    def test_scanned_continuation(self):
        import pymupdf
        import proofreader
        from unittest.mock import patch
        with pymupdf.open() as document:
            document.new_page()
            document.new_page()
            raw = base64.b64encode(document.tobytes()).decode()
        payload = dict(raw=raw,kind='pdf',name='示例甲',page=1,scanOnly=True)
        with patch.object(proofreader,'visual_search',side_effect=[(None,''),([.1,.2,.3,.4],'OCR')]):
            result = proofreader.handle(payload,False,'')
            payload.update(page=result['nextPage'],continuation=True)
            result = proofreader.handle(payload,False,'')
            self.assertEqual(result['page'],2)
            self.assertTrue(result['box'])
