"""Countermove on Streamlit.

The app itself is TypeScript, and its trained brain runs in the visitor's browser, so nothing
they load, type, say or show to the camera leaves their device. Streamlit serves the built page.
"""
from pathlib import Path

import streamlit as st
import streamlit.components.v1 as components

st.set_page_config(page_title="Countermove: one step ahead of a cyber attack", page_icon="🛡️", layout="wide", initial_sidebar_state="collapsed")
st.markdown(
    """<style>
    header[data-testid="stHeader"], [data-testid="stToolbar"], footer {display: none}
    .stApp {background: #0e2730}
    [data-testid="stMainBlockContainer"] {padding: 0; max-width: none}
    [data-testid="stMainBlockContainer"] [data-testid="stVerticalBlock"] {gap: 0}
    iframe[title*="countermove"], [data-testid="stCustomComponentV1"] {position: fixed !important; inset: 0; width: 100vw !important; height: 100vh !important; height: 100dvh !important; display: block; border: 0; z-index: 10}
    </style>""",
    unsafe_allow_html=True,
)
components.declare_component("countermove", path=str(Path(__file__).parent / "dist"))(key="countermove")
