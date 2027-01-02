import type { OpsResponse } from '#shared/types'
import { opMetadata } from '../lib/ops'

export default defineEventHandler((): OpsResponse => ({
  ops: opMetadata(),
}))
