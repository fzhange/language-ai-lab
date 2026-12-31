import type { CSSProperties } from 'react'

// Keep in sync with highlight-plugin/lib/colors.ts and lib/content.css.
// The plugin stores palette IDs, which differ from CSS named colors.
export const PLUGIN_HIGHLIGHT_COLOR_OPTIONS = [
  { id: 'yellow', label: '黄', value: '#ffe08a' },
  { id: 'amber', label: '琥珀', value: '#ffd24d' },
  { id: 'orange', label: '橙', value: '#ffc17a' },
  { id: 'red', label: '红', value: '#ff9e9e' },
  { id: 'pink', label: '粉', value: '#f7b0cd' },
  { id: 'rose', label: '玫红', value: '#f58fb4' },
  { id: 'purple', label: '紫', value: '#d7b3f0' },
  { id: 'violet', label: '靛紫', value: '#c0a6f0' },
  { id: 'blue', label: '蓝', value: '#a6d3f7' },
  { id: 'sky', label: '天蓝', value: '#8ec9ff' },
  { id: 'cyan', label: '青', value: '#9fe4e8' },
  { id: 'teal', label: '蓝绿', value: '#8fd6c4' },
  { id: 'green', label: '绿', value: '#bfe6a6' },
  { id: 'lime', label: '黄绿', value: '#d8ec8a' },
  { id: 'gray', label: '灰', value: '#d5d9de' },
] as const

const PLUGIN_HIGHLIGHT_COLORS: Readonly<Record<string, string>> = Object.fromEntries(
  PLUGIN_HIGHLIGHT_COLOR_OPTIONS.map(({ id, value }) => [id, value]),
)

export function getPluginHighlightStyle(color: string): CSSProperties {
  return {
    backgroundColor: Object.hasOwn(PLUGIN_HIGHLIGHT_COLORS, color) ? PLUGIN_HIGHLIGHT_COLORS[color] : color,
    color: '#1a1a1a',
  }
}
