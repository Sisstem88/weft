<div align="center">

<img src="assets/weft_logo.svg" alt="Weft Logo" width="100" height="100" />

# Weft

**Structured local trackers that weave together without spreadsheet chaos. Backed by DuckDB, shared entities, and a built-in MCP server.**

[Website](https://sisstem88.github.io/weft/) &middot; [Sisstem88 Suite](https://sisstem88.github.io/) &middot; [Releases](https://github.com/Sisstem88/weft/releases) &middot; [User Guide](docs/WEFT_USER_GUIDE.md) &middot; [Architecture](docs/ARCHITECTURE.md) &middot; [Changelog](CHANGELOG.md) &middot; [Contributing](CONTRIBUTING.md) &middot; [Security](SECURITY.md) &middot; [Licence](LICENSE)

</div>

---

## Why Weft?

Spreadsheets are not the answer for tracking real work. They get messy fast, break when someone edits the wrong cell, and were never built to tie your records together. People type names three different ways across five tabs, columns get moved, and lookups snap.

**Weft** gives you something structured and stable instead, running right on your own machine. Add a staff member, customer, product, or supplier once, then pick them from the same clean list across every tracker.

* **Your data stays on your machine:** No logins, no monthly fees, and nothing leaves your computer. Everything sits in a local DuckDB database with a full history of what changed.
* **Clean blank slate or starter templates:** First launch starts completely clear with no fake data to delete. Build your own columns, drop in old `.csv` or `.xlsx` sheets, or pick one of five ready-made templates (**Inventory**, **Sales Log**, **RMA Tracker**, **Coaching Feedback**, **Disciplinary Log**).
* **Weave trackers together:** Click any person, customer, or product to see their full timeline across every tracker, or open the **Weave Map** to view every link at a glance.
* **Built for daily speed and safety:** Pin repeating fields so they stay filled between entries, use one-click `Alt+1..9` presets, undo mistakes immediately, and keep every edit recorded automatically.
* **Works with Parallax and Loom:** Push clean `.parquet` data straight to **[Parallax](https://sisstem88.github.io/Parallax/)** charts without broken VLOOKUPs, or ask **[Loom](https://sisstem88.github.io/Loom/)** in plain English to create trackers and log rows completely offline.

---

## What's Inside

* **Trackers:** Fast entry form on the left, searchable ledger table on the right, with pinned fields, presets, undo, and CSV export.
* **Entities & Weave Map:** One shared list for staff, customers, products, suppliers, or any custom type you add. Switch between the **Directory** table and the visual **Weave Map**, or click any item for its full cross-tracker history.
* **Builder:** Plain-English column editor with 1-click starter templates, drag-and-drop `.csv` / `.xlsx` import, read-only SQL queries, Parallax `.parquet` exports, and single-file `.weft.json` backups.
* **Audit:** Full "who changed what" history across every create, edit, soft-delete, and restore.

---

## Theme Studio & Sanzo Wada Colours

Weft includes a built-in Theme Studio with curated presets (including **Sisstem88 Monochrome**) plus all 348 Sanzo Wada two-, three-, and four-colour combinations in **Dark Ink** or **Washi Paper** mode. The four strands of the Weft logo update live to match your palette, alongside colourblind-friendly modes.

---

## Local AI & MCP Server

When Weft is running, its built-in MCP server listens locally on:

```
http://127.0.0.1:8788/mcp
```

It stays bound strictly to `127.0.0.1` and exposes 19 local tools for building trackers, logging records, managing shared entities, and running read-only SQL queries. Click the **MCP Ready / Active** button in the top-right bar inside Weft to copy the config snippet for **[Loom](https://sisstem88.github.io/Loom/)** or another MCP client.

---

## Quick Start

### Native Desktop App (v0.1.0 Beta)
Download the installer from **[GitHub Releases](https://github.com/Sisstem88/weft/releases)**:
* **macOS:** `.dmg` *(x64, runs on Intel Macs and Apple Silicon via Rosetta)*
* **Windows:** `.exe` & `.msi`
* **Linux:** `.AppImage`, `.deb`, & `.rpm`

### Build & Run From Source

#### Requirements
* **Node.js** 20+ and **npm**
* **Rust** 1.80+ (`rustup default stable`)
* On Linux: `libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `libsoup-3.0-dev`, `libjavascriptcoregtk-4.1-dev`, `libfuse2`

```bash
git clone https://github.com/Sisstem88/weft.git
cd weft
npm install

# Run the native Tauri desktop app
npm run desktop

# Or run the local HTTP/MCP backend and Vite dev server separately
cargo run --manifest-path src-tauri/Cargo.toml --bin weft-server
npm run dev
```

### Tests & Production Build

```bash
npm run typecheck    # TypeScript check
npm test             # Frontend Vitest suite
npm run build        # Production web bundle
npm run test:rust    # Rust unit, DuckDB, and MCP integration tests
```

---

## Documentation

* [Weft User Guide](docs/WEFT_USER_GUIDE.md) - Plain-English glossary, real-world tracker examples, and weaving walkthrough.
* [Architecture & API Reference](docs/ARCHITECTURE.md) - DuckDB schema, REST/IPC routes, and the 19 MCP tools.
* [Changelog](CHANGELOG.md)
* [Contributing](CONTRIBUTING.md)
* [Security Policy](SECURITY.md)

---

## Licence

Released under the [GNU General Public License v3.0](LICENSE) (`GPL-3.0-or-later`). Includes the MIT-licensed [`dictionary-of-colour-combinations`](https://github.com/mattdesl/dictionary-of-colour-combinations) dataset for the Sanzo Wada colours.

Copyright &copy; 2026 SISSTEM88.
