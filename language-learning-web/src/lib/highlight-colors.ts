import type { CSSProperties } from 'react'

// Keep in sync with words-highlight-in-web/lib/colors.ts and lib/content.css.
// The plugin stores palette IDs, which differ from CSS named colors.
const PLUGIN_HIGHLIGHT_COLORS: Readonly<Record<string, string>> = {
  yellow: '#ffe08a', amber: '#ffd24d', orange: '#ffc17a', red: '#ff9e9e',
  pink: '#f7b0cd', rose: '#f58fb4', purple: '#d7b3f0', violet: '#c0a6f0',
  blue: '#a6d3f7', sky: '#8ec9ff', cyan: '#9fe4e8', teal: '#8fd6c4',
  green: '#bfe6a6', lime: '#d8ec8a', gray: '#d5d9de',
}

export function getPluginHighlightStyle(color: string): CSSProperties {
  return {
    backgroundColor: Object.hasOwn(PLUGIN_HIGHLIGHT_COLORS, color) ? PLUGIN_HIGHLIGHT_COLORS[color] : color,
    color: '#1a1a1a',
  }
}
