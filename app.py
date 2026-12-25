"""JARVIS cyber defence on Streamlit.

The app itself is TypeScript, and its trained brain runs in the visitor's browser, so nothing
they type, say, draw or show to the camera leaves their device. Streamlit serves the built page.
"""
from pathlib import Path

import streamlit as st
import streamlit.components.v1 as components

st.set_page_config(page_title="JARVIS: one step ahead of a cyber attack", page_icon="🛡️", layout="wide", initial_sidebar_state="collapsed")
st.markdown(
    """<style>
    header[data-testid="stHeader"], [data-testid="stToolbar"], footer {display: none}
    .stApp {background: #0b1a1f}
    [data-testid="stMainBlockContainer"] {padding: 0; max-width: none}
    [data-testid="stMainBlockContainer"] [data-testid="stVerticalBlock"] {gap: 0}
    iframe {height: 100dvh !important; width: 100%; display: block; border: 0}
    </style>""",
    unsafe_allow_html=True,
)
components.declare_component("jarvis", path=str(Path(__file__).parent / "dist"))(key="jarvis")
