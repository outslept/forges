import { buildSummary } from '../lib/summary'

export default defineEventHandler(event => buildSummary(getQuery(event).raw === '1'))
