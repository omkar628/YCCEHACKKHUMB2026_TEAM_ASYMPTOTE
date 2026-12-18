# Frontend Design System & Architecture (`frontend.md`)

## Orbital Planet Health Monitor — Agriculture Stress (ESA Sentinel-2 L2A)

> **Purpose:** This document defines the visual design system, typography, color tokens, asset wiring, and React component layout for the frontend web application, modeled after a high-contrast dark aerospace/editorial aesthetic.

---

## 1. Visual Aesthetic & Design Principles

* **Theme:** Ultra-dark, high-contrast **Editorial Aerospace** interface. Pure black canvas (`#000000`) paired with obsidian UI frames (`#0D0D0D`), crisp `1px` hairline borders, and vivid **Signal Orange (`#FF4D00`)** accents.
* **Hero-to-Workspace Flow:** Opens with a full-bleed atmospheric hero using your custom background image in `src/assets/`, seamlessly fading into `#000000` before transitioning into the interactive **2D Spectral Microscope** workspace.
* **Data-First Clarity:** Satellite imagery and spectral curves are the visual focal points. UI chrome stays minimal, monochrome, and razor-sharp so the color-coded crop stress overlays (`RdYlGn`) and wavelength plots pop immediately.

---

## 2. Design Tokens (Color, Typography & Spacing)

### Color Palette

| Token | Hex / Value | Usage |
| --- | --- | --- |
| `--bg-canvas` | `#000000` | Main page background |
| `--bg-surface` | `#0D0D0D` | Framed workspace panels, map container, chart cards |
| `--bg-elevated` | `#161616` | Hover states, dropdowns, active pills, modal backgrounds |
| `--border-hairline` | `rgba(255, 255, 255, 0.12)` | All card, divider, and panel borders (`1px solid`) |
| `--accent-primary` | `#FF4D00` | Primary CTA buttons, active layer indicator, footer block |
| `--accent-primary-hover` | `#E04400` | Hover state for primary buttons |
| `--accent-earth` | `#C29263` | Secondary warm highlight card (e.g., District Action Brief callout) |
| `--text-primary` | `#FFFFFF` | Headlines, active values, primary labels |
| `--text-secondary` | `#A1A1AA` | Descriptions, axis labels, helper text |
| `--text-muted` | `#52525B` | Timestamps, gridlines, inactive metadata |
| `--status-valid` | `#22C55E` | `Valid Farmland` badge & healthy crop indicators |
| `--status-warn` | `#F59E0B` | Early stress warnings (`NDRE`/`NDMI` drop) |
| `--status-danger` | `#EF4444` | Severe stress or `Rejected (Confounder)` badge |

### Typography

Load via Google Fonts in `frontend/index.html`:

* **Display / Editorial Serif:** `Instrument Serif` (or `Playfair Display`) — used for the Hero headline, major section titles, and the oversized brand mark in the Signal Orange footer.
* **UI Sans-Serif:** `Inter` — used for navigation, buttons, body copy, and descriptions.
* **Technical Monospace:** `JetBrains Mono` — strictly used for GPS coordinates (`21.1450° N, 79.0880° E`), wavelengths (`705 nm`), latency readouts (`18 ms`), and spectral index values (`NDVI`, `NDRE`, `NDMI`).

### Borders & Radius

* **Panels & Frames:** `rounded-xl` (`12px`) with `1px solid rgba(255,255,255,0.12)`.
* **Buttons & Pills:** `rounded-md` (`6px`) for primary actions, `rounded-full` for live status/latency badges.
* **Zero Heavy Drop Shadows:** Rely on surface contrast (`#000000` vs `#0D0D0D`) and hairline borders rather than blurry shadows.

---

## 3. Asset Integration (`src/assets/`)

Place your background image inside `frontend/src/assets/` (e.g., `frontend/src/assets/hero-bg.jpg`).

### Hero Background Implementation Rules

* Render the image full-bleed (`w-full h-[85vh] object-cover object-center`) behind the hero header.
* Apply a **two-layer dark gradient scrim** over the image so white editorial text remains 100% legible and the bottom edge melts cleanly into the `#000000` body:

  ```css
  background: linear-gradient(
    to bottom,
    rgba(0, 0, 0, 0.35) 0%,
    rgba(0, 0, 0, 0.15) 45%,
    rgba(0, 0, 0, 0.85) 85%,
    #000000 100%
  );
  ```

---

## 4. Page & Component Architecture

### A. Sticky Minimal Navbar (`Navbar.jsx`)

* Fixed top bar (`h-14`), `bg-black/70 backdrop-blur-md border-b border-white/10`.
* **Left:** Minimal geometric logo + `ORBITAL HEALTH MONITOR` (uppercase, tracked-out sans).
* **Right:** Anchor links (`Microscope`, `Validation`, `District Brief`) + primary Signal Orange button (`Launch Live Map`).

### B. Full-Bleed Editorial Hero (`HeroSection.jsx`)

* Uses `src/assets/hero-bg.jpg` with the bottom fade-to-black scrim.
* Centered stack:
  * Small pill badge: `ESA SENTINEL-2 L2A • NAGPUR AGRICULTURAL BELT` (monospace).
  * Editorial Serif H1 (`text-5xl md:text-7xl`): *"See Crop Stress Before It Turns Yellow."*
  * Subtitle (`text-zinc-300 max-w-xl`): Concise 1-sentence explanation of real-time 12-band Red-Edge & SWIR orbital intelligence.
  * Primary CTA (`bg-[#FF4D00]`): `Open Spectral Microscope ↓` (smooth-scrolls directly to the live map workspace).

### C. The Spectral Microscope Workspace (`MicroscopeWorkspace.jsx`)

Framed inside a sleek obsidian studio container (`bg-[#0D0D0D] border border-white/12 rounded-xl overflow-hidden`) matching the dark app frames in the reference design:

1. **Workspace Top Bar:**

   * Displays Region (`Nagpur, MH`), Dates (`T1` vs `T2`), and a live **Layer Switcher** segmented control:
     * `[ True RGB ]` | `[ Crop Stress (NDRE/NDMI) ]` | `[ Confounder Mask ]`
   * Opacity slider (`0%–100%`) for inspecting overlays against the dark base map.

2. **Left Column (65% width) — 2D Interactive Map (`MapView.jsx`):**

   * Built with **Leaflet** using dark **CartoDB Dark Matter** base tiles (`https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png`).
   * Drapes the Python-generated PNGs (`rgb_t2.png`, `stress_t2.png`, `confounder_mask.png`) over exact `bounds` from `GET /metadata`.
   * Clicking any pixel drops a high-contrast Signal Orange crosshair marker and fires `GET /pixel?lat=...&lon=...`.

3. **Right Column (35% width) — Live Pixel Inspector (`SpectralChart.jsx`):**

   * **Header Row:**
     * Status Badge: `Valid Farmland` (Green) or `Rejected: Cloud / Bright Roof` (Red/Gray).
     * Live Latency Pill (Monospace): e.g., `⚡ 18 ms` (proves `< 500 ms` benchmark live on stage).
     * Clicked Coordinates (Monospace): `21.1450° N, 79.0880° E`.
   * **12-Band Spectral Curve (Plotly / Recharts):**
     * Pure dark chart background (`transparent`), subtle dashed gridlines (`rgba(255,255,255,0.08)`).
     * **X-axis:** Wavelength (`443 nm` to `2190 nm`).
     * **Y-axis:** Reflectance (`0.0` to `1.0`).
     * **Two Lines:** `T1 Baseline` (dashed `#A1A1AA`) vs. `T2 Current` (solid `#FF4D00` or `#22C55E`).
     * Shaded vertical highlight bands marking **Red-Edge (`705–783 nm`)** and **SWIR (`1610 nm`)**.
   * **Spectral Index Readouts (3-column monospace grid):**
     * `NDVI` (Greenness) | `NDRE` (Early Chlorophyll) | `NDMI` (Canopy Moisture), each showing `T2` value and `Δ (T2 - T1)`.

### D. Actionable District Brief & Validation Strip (`DistrictBrief.jsx`)

* Two-column asymmetric grid (inspired by the warm sand + dark card pair in the reference):
  * **Left Card (Warm Earth Accent `#C29263` with crisp black text):** High-level District Severity Score, % of farmland under early stress, and an **`Export District Brief (.md)`** button.
  * **Right Card (Obsidian `#0D0D0D` with white text):** Quantitative proof from `EVAL_REPORT.md` — Confounder Rejection % vs. Naive 1-Band Thresholding, RGB Lead-Time pixels flagged, and p95 Click Latency.

### E. Signature Signal Orange Footer (`Footer.jsx`)

* Full-width `#FF4D00` block with stark black (`#000000`) typography.
* Oversized editorial serif display text across the top (e.g., `Orbital` on the left, `Health` on the right), followed by a crisp hairline divider and project credits (Team Name, YCCE HackKumbh 2026, SDG-01, ESA Sentinel-2 L2A attribution).

---

## 5. Implementation Checklist for Frontend Agents

1. **Setup:** Initialize Vite + React + Tailwind CSS inside `frontend/`. Install `leaflet`, `react-leaflet`, `recharts` (or `plotly.js-dist-min`), and `lucide-react`.
2. **Fonts:** Import `Instrument Serif`, `Inter`, and `JetBrains Mono` in `index.html` and configure them in `tailwind.config.js`.
3. **Asset Path:** Import the user's background image via ES module (`import heroBg from './assets/hero-bg.jpg'`) so Vite bundles it cleanly.
4. **API Base URL:** Read from `import.meta.env.VITE_API_URL || "http://localhost:8000"`.
5. **Zero-Lag UX:** Keep the Leaflet map mounted and swap image overlay URLs/opacity without re-initializing the map; measure and display round-trip click latency right in the inspector header.