# 🎯 Darts Scoreboard

A clean, fast web app for **N-Round High Score Darts** with an interactive dartboard, live leaderboard, and final-round clutch math.

## Quick Start

```bash
python3 -m http.server 8001
```

Open **http://localhost:8001** in your browser.

## Features
- **Custom players & N rounds** (`5`, `10`, `15`, `20`, or any `1–50`; remembers your last player names).
- **Large Interactive Dartboard** with live hover preview (`T20 · 60 pts`) and slightly enlarged treble/double/bull click targets.
- **Live Lead & Final-Round Clutch Math** (e.g., *"Need 47 in 3 darts to win — Avg 15.7/dart needed"*).
- **Auto-End Turn (3 darts)** with a 3-second countdown and a **Manual** toggle + **Hold** button.
- **1-click Edit & Undo**, voice announcer + sound effects, round-by-round scorecard, and keyboard shortcuts (`Space` next turn, `Z` undo, `M` miss).

## Running Tests

```bash
node tests/run-tests.mjs
```
