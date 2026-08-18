---
name: Obsidian Precision
colors:
  surface: '#131315'
  surface-dim: '#131315'
  surface-bright: '#39393b'
  surface-container-lowest: '#0e0e10'
  surface-container-low: '#1b1b1d'
  surface-container: '#1f1f21'
  surface-container-high: '#2a2a2c'
  surface-container-highest: '#353437'
  on-surface: '#e4e2e4'
  on-surface-variant: '#c0c6d6'
  inverse-surface: '#e4e2e4'
  inverse-on-surface: '#303032'
  outline: '#8b91a0'
  outline-variant: '#414754'
  surface-tint: '#aac7ff'
  primary: '#aac7ff'
  on-primary: '#003064'
  primary-container: '#3e90ff'
  on-primary-container: '#002957'
  inverse-primary: '#005db8'
  secondary: '#47e266'
  on-secondary: '#003910'
  secondary-container: '#09bf49'
  on-secondary-container: '#004615'
  tertiary: '#ffb4aa'
  on-tertiary: '#690004'
  tertiary-container: '#ff5447'
  on-tertiary-container: '#5c0003'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#d6e3ff'
  primary-fixed-dim: '#aac7ff'
  on-primary-fixed: '#001b3e'
  on-primary-fixed-variant: '#00468d'
  secondary-fixed: '#6cff82'
  secondary-fixed-dim: '#47e266'
  on-secondary-fixed: '#002106'
  on-secondary-fixed-variant: '#00531a'
  tertiary-fixed: '#ffdad5'
  tertiary-fixed-dim: '#ffb4aa'
  on-tertiary-fixed: '#410001'
  on-tertiary-fixed-variant: '#930007'
  background: '#131315'
  on-background: '#e4e2e4'
  surface-variant: '#353437'
  surface-base: '#1C1C1E'
  surface-elevated: '#2C2C2E'
  surface-overlay: '#3A3A3C'
  text-primary: '#FFFFFF'
  text-secondary: '#AEAEB2'
  apple-blue: '#0A84FF'
  apple-green: '#30D158'
  apple-red: '#FF453A'
  apple-orange: '#FF9F0A'
typography:
  headline-lg:
    fontFamily: Inter
    fontSize: 34px
    fontWeight: '700'
    lineHeight: 41px
    letterSpacing: -0.02em
  headline-lg-mobile:
    fontFamily: Inter
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 34px
    letterSpacing: -0.01em
  headline-md:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 30px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Inter
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 25px
    letterSpacing: '0'
  body-lg:
    fontFamily: Inter
    fontSize: 19px
    fontWeight: '400'
    lineHeight: 26px
    letterSpacing: '0'
  body-md:
    fontFamily: Inter
    fontSize: 17px
    fontWeight: '400'
    lineHeight: 24px
    letterSpacing: '0'
  body-sm:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '400'
    lineHeight: 21px
    letterSpacing: '0'
  label-numeric:
    fontFamily: Inter
    fontSize: 17px
    fontWeight: '600'
    lineHeight: 22px
  label-caps:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '600'
    lineHeight: 16px
    letterSpacing: 0.06em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  touch-target: 44px
  gutter: 1.5rem
  margin-mobile: 1.25rem
  margin-desktop: 4rem
  stack-xs: 0.25rem
  stack-sm: 0.75rem
  stack-md: 1.25rem
  section-gap: 2.5rem
---

## Brand & Style
The design system transitions the premium, editorial feel of its predecessor into a high-performance dark environment. The brand personality is sophisticated, nocturnal, and focused, shifting from "glass and light" to "obsidian and neon." It targets power users and financial enthusiasts who require clarity in low-light environments without sacrificing the high-end hardware aesthetic.

The visual style is **Modern / Glassmorphic**, heavily influenced by pro-tier dark modes. It utilizes deep charcoal foundations to minimize eye strain while employing vibrant, light-emitting accents to highlight critical financial data. The interface should feel like a precision instrument—dark, sleek, and exceptionally legible.

## Colors
The palette is optimized for high-contrast accessibility on deep surfaces, utilizing Apple's system dark colors which are slightly more desaturated and vibrant than their light-mode counterparts to prevent "glow" bleeding.

- **Foundations:** The primary background is a deep charcoal (`#1C1C1E`). Layered containers use progressively lighter tones (`#2C2C2E` and `#3A3A3C`) to establish hierarchy.
- **Accents:** Use Apple Blue (`#0A84FF`) for primary interactions and system-level cues.
- **Semantic Logic:** Success and growth are represented by Apple Green (`#30D158`). Debt, errors, and critical alerts use Apple Red (`#FF453A`). Warnings utilize Apple Orange (`#FF9F0A`).
- **Typography:** Headlines and primary content must be pure White (`#FFFFFF`) or high-opacity off-white to ensure a minimum 7:1 contrast ratio against the charcoal base.

## Typography
**Inter** is maintained as the primary typeface for its neutral, high-legibility characteristics that excel in dark mode. 

- **Financial Clarity:** For all balance displays, transaction amounts, and data tables, strictly enforce `tabular-nums` to ensure vertical alignment of decimal points.
- **Optical Weight:** Typography in dark mode can often appear "thicker" than in light mode; ensure tracking (letter spacing) for headlines remains tight to maintain the premium feel without losing legibility.
- **Secondary Text:** Use a reduced opacity or the `text-secondary` color for labels to create a clear visual step-down from primary data.

## Layout & Spacing
The layout follows a **Fixed Grid** model for desktop and a **Fluid** model for mobile, emphasizing a centered and breathable content stream.

- **Spacing Rhythm:** Based on an 8px scale. Use `stack-md` (20px) for standard grouping and `section-gap` (40px) to separate major content blocks.
- **Grid:** Desktop views target a 1200px max-width container with 12 columns. Mobile views utilize a 20px (`margin-mobile`) safe area.
- **Touch Targets:** All interactive elements must adhere to a minimum 44px height/width to maintain accessibility standards.

## Elevation & Depth
In this dark mode environment, depth is communicated through **Tonal Layering** and **Glassmorphism** rather than traditional drop shadows.

- **Layering Logic:** The background (`#1C1C1E`) is the furthest plane. Cards and main containers sit at the next level (`#2C2C2E`). Floating elements like menus or modals sit highest (`#3A3A3C`).
- **Glass Effects:** Navigation bars and sticky headers use a 20px backdrop-blur with a 70% opacity tint of the background color. This creates a "smoked glass" effect.
- **Borders:** Instead of shadows, use "High-Contrast Outlines." Cards should have a 1px solid border using `#48484A` or a 10% white stroke to define edges against the dark background.
- **Inner Glow:** Interactive components like buttons can use a subtle 0.5px inner-stroke of lighter color to simulate a beveled, tactile edge.

## Shapes
The shape language is **Rounded**, echoing the industrial design of premium glass-and-metal devices.

- **Cards:** Use `rounded-xl` (1.5rem / 24px) for all primary content containers.
- **Input Fields/Chips:** Use `rounded-lg` (1rem / 16px) for a softer, modern appearance.
- **Buttons:** Maintain the pill-shaped (fully rounded) aesthetic for all primary and secondary actions to ensure they are instantly recognizable as interactive.

## Components
- **Buttons:** Primary buttons use a solid Apple Blue (`#0A84FF`) with white text. Secondary buttons should use a "ghost" style with a `#2C2C2E` background and blue text.
- **Cards:** Cards should be border-defined. Avoid shadows; instead, use the `#2C2C2E` surface color and a subtle `#3A3A3C` stroke.
- **Input Fields:** Backgrounds should be slightly darker than the card they sit on (or `#1C1C1E`). Upon focus, use a 2px Apple Blue stroke and a subtle outer glow of the same color.
- **Transaction Lists:** Use `label-numeric` for all prices. Positive values should be Apple Green; negative values should be primary text color with a dim `text-secondary` minus sign to avoid visual clutter.
- **Budget Bars:** The track uses `#3A3A3C`. The fill is a solid Apple Blue or a gradient from Apple Blue to Apple Green, always with pill-shaped caps.
- **Navigation:** The bottom tab bar (mobile) or top nav (desktop) must be a "Smoked Glass" container with active icons highlighted in Apple Blue.