<div align="center">

<img src="assets/weft_logo.svg" alt="Weft Logo" width="100" height="100" />

# Weft

**Local-first operational trackers that weave together cleanly — backed by DuckDB, shared entities, and a built-in MCP server.**

[Website](https://sisstem88.github.io/weft/) &middot; [Releases](https://github.com/Sisstem88/weft/releases) &middot; [User Guide](docs/WEFT_USER_GUIDE.md) &middot; [Changelog](CHANGELOG.md) &middot; [Contributing](CONTRIBUTING.md) &middot; [Security](SECURITY.md) &middot; [Licence](LICENSE)

</div>

---

## Why Weft?

Spreadsheets start simple, then quietly turn into a mess. People type names three different ways, columns drift, rows vanish without a trace, and trying to connect your Inventory, Sales, RMAs, and Coaching logs means wrestling with fragile VLOOKUPs.

**Weft** replaces those spreadsheets with clean, structured trackers that run 100% locally on your machine. You define your people, customers, products, or suppliers once as shared entities, then link them across as many trackers as you like. Everything sits in a local DuckDB database with a full audit trail and zero cloud lock-in.

* **Private by default:** Everything stays on your device in a single local DuckDB file. No accounts, no subscriptions, and no telemetry.
* **Start clean or use a template:** First launch opens to a blank slate. Build from scratch, import a `.csv` / `.xlsx` sheet, or click one of five starter templates (**Inventory**, **Sales Log**, **RMA Tracker**, **Coaching Feedback**, **Disciplinary Log**) already wired to weave together.
* **Weave trackers through shared entities:** Pick a person, customer, or product from one shared directory. Click any entity to see its full cross-tracker timeline, or switch to the **Weave Map** to see how your trackers connect.
* **Built for speed:** Pin sticky fields that stay filled between entries, trigger `Alt+1..9` quick-log presets, search with fuzzy dropdowns, and undo mistakes in one click.
* **Ready for local AI and BI:** Every tracker generates a live read-only SQL view (`v_<slug>`), exports `.parquet` snapshots straight to **Parallax**, and exposes 19 local MCP tools so **Loom** (or any MCP client) can build trackers and log data without touching the cloud.

---

## What's Inside

* **Trackers** — Fast split-screen entry rail and filterable ledger table with pinned fields, keyboard presets, soft-delete, and CSV export.
* **Entities & Weave Map** — One shared directory for staff, customers, products, suppliers, or any custom type you add. Flip between the **Directory** table and the visual **Weave Map**, or click any entity for its full history across every tracker.
* **Builder** — Plain-English schema editor with 1-click starter templates, drag-and-drop `.csv` / `.xlsx` import, read-only SQL query runner, Parallax `.parquet` staging, and portable `.weft.json` workspace backup and restore.
* **Audit** — Automatic change log recording who created, edited, deleted, or restored every entry.

---

## Theme Studio & Sanzo Wada Colour Engine

Weft includes a contrast-verified Theme Studio built on Sanzo Wada's *A Dictionary of Colour Combinations*. Pick from curated presets or browse all 348 two-, three-, and four-colour combinations in **Dark Ink** or **Washi Paper** mode. The four-strand Weft logo updates live to match your chosen palette, alongside built-in colourblind-friendly modes.

---

## Local AI & MCP Server

When Weft is open, its embedded MCP server listens locally on:

```
http://127.0.0.1:8788/mcp
```

It uses Streamable HTTP (`POST /mcp`) and stays strictly bound to `127.0.0.1`. Click the **MCP Ready / Active** pill in the top bar to inspect all 19 tools and copy ready-to-paste config for **Loom** or other MCP clients.

---

## Quick Start

### Native Desktop App
Download the installer for **macOS** (`.dmg`), **Windows** (`.exe` / `.msi`), or **Linux** (`.AppImage` / `.deb` / `.rpm`) from **[GitHub Releases](https://github.com/Sisstem88/weft/releases)**.

### Build & Run From Source

#### Requirements
* **Node.js** 20+ and **npm**
* **Rust** 1.80+ (`rustup default stable`)
* On Linux: `libwebkit2gtk-4.1-dev`, `libappindicator3-dev`, `librsvg2-dev`

```bash
git clone https://github.com/Sisstem88/weft.git
cd weft
npm install

# Run the native Tauri desktop app
npm run desktop

# Or run the local HTTP/MCP backend + Vite dev server separately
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

## More Documentation

* [Weft User Guide](docs/WEFT_USER_GUIDE.md) — Plain-English glossary, real-world tracker examples, and weaving walkthrough.
* [Changelog](CHANGELOG.md)
* [Contributing](CONTRIBUTING.md)
* [Security Policy](SECURITY.md)

---

## Licence

Released under the [GNU General Public License v3.0](LICENSE) (`GPL-3.0-or-later`). Includes the MIT-licensed [`dictionary-of-colour-combinations`](https://github.com/mattdesl/dictionary-of-colour-combinations) dataset for the Sanzo Wada Colour Engine.

Copyright &copy; 2026 SISSTEM88.
