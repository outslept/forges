import type { PlaygroundTab } from '~/types'

const providerIcons = Object.fromEntries(
  Object.entries(import.meta.glob('../assets/providers/*.svg', { eager: true, query: '?url', import: 'default' }))
    .map(([path, url]) => [
      path.split('/').pop()!.replace('.svg', ''),
      url as string,
    ]),
)

export function iconFor(forge?: string): string | undefined {
  return forge ? providerIcons[forge] : undefined
}

export function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2)
}

export const PAGES: Record<PlaygroundTab, { title: string, lead: string }> = {
  overview: {
    title: 'Overview',
    lead: 'What each configured provider returns right now: latest threads, checks, releases, alerts, live events and webhooks.',
  },
  browse: {
    title: 'Browse',
    lead: 'Pick a provider, then walk its repositories, threads, files and commits without writing a query.',
  },
  explorer: {
    title: 'Explorer',
    lead: 'Call any operation in the registry with your own arguments, inspect the response and see how long it took.',
  },
  capabilities: {
    title: 'Capabilities',
    lead: 'What the selected provider supports natively, what it emulates and what it leaves out.',
  },
}
