from pathlib import Path
from streamlit.testing.v1 import AppTest
ROOT = Path(__file__).parent.parent

def test_streamlit_page_runs():
    assert not AppTest.from_file(str(ROOT / "app.py")).run(timeout=30).exception

def test_built_page_is_complete():
    html = (ROOT / "dist/index.html").read_text()
    import re
    for f in re.findall(r'(?:src|href)="\./([^"]+)"', html): assert (ROOT / "dist" / f).exists(), f
    assert (ROOT / "dist/hands/hands.js").exists()
