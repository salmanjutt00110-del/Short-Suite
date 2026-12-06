# ShortSuite Design System (Phase 02.5 — Motion & 3D Interaction Upgrade)

## 1. Visual Direction

ShortSuite uses a luminous, commercial light SaaS foundation (`#F8FBFF` / `#FFFFFF`) accented by `#DCEEFF` sky tints, `#38BDF8 → #2563EB → #8B5CF6` gradients, CSS 3D device perspective, and controlled `motion/react` animations with global `prefers-reduced-motion` support (`<MotionConfig reducedMotion="user">`).

## 2. Official Color Tokens

Defined in `styles/tokens.css` and `app/globals.css`:

| Token | Hex / Value | Role |
| :--- | :--- | :--- |
| `--ss-bg` | `#F8FBFF` | Main background |
| `--ss-bg-secondary` | `#DCEEFF` | Light blue highlights & workspace strip |
| `--ss-surface` | `#FFFFFF` | White cards & opaque mobile navigation drawer |
| `--ss-surface-elevated` | `#F3F8FF` | Form inputs & nested subtle containers |
| `--ss-blue-sky` | `#38BDF8` | Sky blue gradient start & check icons |
| `--ss-blue` | `#2563EB` | Primary blue action accent & active borders |
| `--ss-violet` | `#8B5CF6` | Secondary violet gradient end & highlights |
| `--ss-violet-soft` | `#C4B5FD` | Soft violet ambient accents |
| `--ss-text` | `#111827` | Primary accessible dark text |
| `--ss-text-secondary` | `#475569` | High-contrast supporting copy |
| `--ss-text-muted` | `#64748B` | Secondary labels & metadata |
| `--ss-caption-red` | `#FF2D2D` | **Reserved exclusively** for the *Shani Red Glow* caption preset |

## 3. Motion & 3D System

- **Library**: `motion` (`motion/react`) wrapped globally with `<MotionConfig reducedMotion="user">`.
- **CSS 3D Smartphone Showcase**: `.ss-perspective-stage`, `.ss-phone-3d` (floating 3D perspective device + glass pedestal + metallic side bezel + `.ss-play-glow` badge).
- **Scroll Reveals**: `RevealBlock`, `StaggerGrid`, `StaggerCard` (`viewport={{ once: true, amount: 0.12-0.16 }}`) animating `transform` and `opacity` only.
- **Controlled Caption Demos**: `CaptionPreviewRenderer` word-by-word highlight cycle with interactive Play/Pause controls and automatic reduced-motion disablement.
