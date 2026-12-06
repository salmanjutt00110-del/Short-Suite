# ShortSuite Asset Inventory

All original owner-supplied files at `G:\Short Suite\` remain **untouched in their original location**. Working web copies and icon extractions were created under `public/brand/` and `app/`.

## 1. Original Assets Supplied

| Original Filename | File Type | Dimensions / Size | Actual Location | Intended Use | Used in Website | Optimized Copy Created |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `logo.png` | PNG (RGBA, transparent background) | `1536 × 1024` px (1,463,219 bytes) | `G:\Short Suite\logo.png` | Official primary ShortSuite brand logo (clapperboard S + wordmark + AI VIDEO STUDIO badge) | Yes (via optimized web copies) | Yes: `public/brand/shortsuite-logo.png`, `public/brand/shortsuite-icon.png`, `app/icon.png`, `app/apple-icon.png`, `app/favicon.ico` |
| `shortsuite-a-to-z-guide.pdf` | PDF Document | 28 pages (565,100 bytes) | `G:\Short Suite\shortsuite-a-to-z-guide.pdf` | Primary product specification & single source of truth | Reference specification only (not published as a download) | No |

## 2. Derived Web & Metadata Assets (Created from `logo.png`)

| Output File | File Type | Dimensions | File Size | Derivation Method | Website Placement |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `public/brand/shortsuite-logo.png` | PNG (RGBA) | `1024 × 783` px | 554,256 bytes | Trimmed transparent margins from `logo.png`, removed low-alpha noise, resized cleanly via Lanczos | Footer, `/login`, and `/signup` brand cards |
| `public/brand/shortsuite-icon.png` | PNG (RGBA) | `512 × 512` px | 184,526 bytes | Connected-component extraction of the clapperboard **S** mark from `logo.png`, centered on transparent square | Navbar lockup (`BrandLogo`) |
| `app/icon.png` | PNG (RGBA) | `512 × 512` px | 145,431 bytes | Extracted clapperboard **S** mark placed inside a `#0A0A12` rounded badge with subtle violet border | Next.js App Router web app icon metadata |
| `app/apple-icon.png` | PNG (RGB) | `180 × 180` px | 21,715 bytes | Extracted clapperboard **S** mark composited onto opaque `#0A0A12` rounded badge | Apple iOS touch icon metadata |
| `app/favicon.ico` | ICO (multi-size) | `16×16`, `32×32`, `48×48` | 7,489 bytes | Multi-resolution favicon generated from the `#0A0A12` badged clapperboard **S** icon | Browser tab favicon |

## 3. Assets Not Supplied in Workspace

- **Separate standalone app icon file**: Not present; extracted cleanly from `logo.png`'s clapperboard **S** emblem.
- **OpalClip design reference**: Not present in `G:\Short Suite`.
- **Pre-rendered demo MP4 video**: Not present in `G:\Short Suite`; hero displays an explicitly labeled interactive UI `Product Preview`.
