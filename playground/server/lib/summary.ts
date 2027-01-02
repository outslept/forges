import type { ForgeProvider, RepoRef } from 'forges'
import type { SummaryProvider, SummaryResponse } from '#shared/types'
import type { ErrorInfo } from './forges'
import { notificationKey, threadKey } from 'forges'
import { demoRepo, errorBody, redactRaw, skippedProviders, useForges, webhookEvents } from './forges'

const LATEST = 5

const NONE: { value?: undefined, error?: undefined } = {}

async function attempt<T>(run: () => Promise<T>): Promise<{ value?: T, error?: ErrorInfo }> {
  try {
    return { value: await run() }
  }
  catch (caught) {
    return { error: errorBody(caught).body.error }
  }
}

async function repoFor(provider: ForgeProvider): Promise<RepoRef | undefined> {
  const configured = demoRepo(provider)
  if (configured) {
    return { forge: provider.forge, instance: provider.instance, ...configured }
  }
  return provider.can('repos.list')
    ? (await provider.repos.list({ perPage: 1 }).page()).items[0]?.ref
    : undefined
}

async function latest(provider: ForgeProvider, repo: RepoRef | undefined): Promise<SummaryProvider['latest']> {
  if (provider.can('notifications.list')) {
    const page = await provider.notifications.list({ perPage: LATEST }).page()
    return {
      type: 'notifications',
      items: page.items.slice(0, LATEST).map(item => ({
        key: notificationKey(item.ref),
        title: item.title,
        reason: item.reason,
        updatedAt: item.updatedAt.toISOString(),
        raw: item.raw,
      })),
      warnings: page.warnings ?? [],
    }
  }
  if (!repo) {
    return { type: 'none', items: [], warnings: [] }
  }
  const page = await provider.threads.list(repo, { state: 'all', perPage: LATEST }).page()
  return {
    type: 'threads',
    repo: `${repo.owner}/${repo.name}`,
    items: page.items.slice(0, LATEST).map(thread => ({
      key: threadKey(thread.ref),
      title: thread.title,
      state: thread.state,
      updatedAt: thread.updatedAt?.toISOString(),
      raw: thread.raw,
    })),
    warnings: page.warnings ?? [],
  }
}

async function checks(provider: ForgeProvider, repo: RepoRef): Promise<SummaryProvider['checks']> {
  const { items: [pull] } = await provider.threads.list(repo, { kind: 'pull_request', state: 'open', perPage: 1 }).page()
  if (!pull) {
    return undefined
  }
  const [{ items }, thread] = await Promise.all([
    provider.threads.checks(pull.ref),
    provider.threads.get(pull.ref),
  ])
  return {
    title: pull.title,
    summary: thread.checks,
    items: items.map(check => ({
      name: check.name,
      state: check.state,
      url: check.url,
      raw: check.raw,
    })),
  }
}

export async function buildSummary(showRaw: boolean): Promise<SummaryResponse> {
  const providers = await Promise.all(useForges().providers.map(async (provider) => {
    const key = `${provider.forge}/${provider.instance}`
    const repo = await repoFor(provider).catch(() => undefined)
    const [listing, checkResult, release, alerts] = await Promise.all([
      attempt(() => latest(provider, repo)),
      repo && provider.can('threads.checks', 'pull_request')
        ? attempt(() => checks(provider, repo))
        : NONE,
      repo && provider.can('releases.latest')
        ? attempt(() => provider.releases.latest(repo))
        : NONE,
      repo && provider.can('securityAlerts.list')
        ? attempt(() => provider.securityAlerts.list(repo, { state: 'open', perPage: LATEST }).page())
        : NONE,
    ])
    return {
      key,
      forge: provider.forge,
      instance: provider.instance,
      repo: repo
        ? `${repo.owner}/${repo.name}`
        : undefined,
      capabilities: { ...provider.capabilities },
      latest: listing.value,
      checks: checkResult.value,
      release: release.value && {
        tag: release.value.tag,
        name: release.value.name,
        publishedAt: release.value.publishedAt?.toISOString(),
        url: release.value.url,
        assets: release.value.assets?.map(asset => ({ name: asset.name })),
      },
      alerts: alerts.value && {
        items: alerts.value.items.slice(0, LATEST),
        warnings: alerts.value.warnings ?? [],
      },
      errors: [
        listing.error,
        checkResult.error,
        release.error,
        alerts.error,
      ].filter(
        (error): error is ErrorInfo => error !== undefined,
      ),
      webhooks: webhookEvents(key).map(event => ({
        ...event,
        occurredAt: event.occurredAt.toISOString(),
      })),
      stream: provider.can('sources.stream'),
    }
  }))
  const body: SummaryResponse = {
    providers,
    skipped: skippedProviders(),
  }
  return showRaw
    ? body
    : redactRaw(body)
}
