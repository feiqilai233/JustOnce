import base64
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading

import pymupdf


slots = threading.BoundedSemaphore(2)


def render(document):
    executable = shutil.which('soffice') or r'C:\Program Files\LibreOffice\program\soffice.com'
    with slots, tempfile.TemporaryDirectory() as directory:
        folder = Path(directory)
        source = folder / 'proof.docx'
        source.write_bytes(document)
        subprocess.run([executable, '--headless', '--norestore',
                        '-env:UserInstallation=' + (folder / 'profile').as_uri(),
                        '--convert-to', 'pdf', '--outdir', directory, str(source)],
                       capture_output=True, timeout=40,
                       creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
        with pymupdf.open(source.with_suffix('.pdf')) as document_pdf:
            images = []
            for index in range(min(20, len(document_pdf))):
                pixels = document_pdf[index].get_pixmap(dpi=144)
                images.append(base64.b64encode(pixels.tobytes('png')).decode('ascii'))
            return dict(images=images, total=len(document_pdf))
