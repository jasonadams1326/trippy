/** One show. `from` is the level (0 to 1) already reached when it began. */
export type Show = { power: number; startedAt: number; from: number }

declare module 'claude-code' {
  interface PluginState {
    trippy: { show: Shaped<Show | null>; beat: number }
  }
}
