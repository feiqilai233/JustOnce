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
