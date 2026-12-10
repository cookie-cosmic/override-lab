// Cache layer: builds the rating model + archetypes once per event, invalidated on writes.
import * as db from './db.js'
import { buildRatings } from './engine/ratings.js'
import { buildArchetypes } from './engine/style.js'
import { requestContext } from './request-context.js'

const cache = new Map()

export function analysis(sku, { fresh = false } = {}) {
  const ownerTeam = requestContext.getStore()?.workspaceTeam || null
  const key = JSON.stringify([sku, ownerTeam])
  if (!fresh && cache.has(key)) return cache.get(key)
  const event = db.getEvent(sku)
  if (!event) return null
  const matches = db.getMatches(sku)
  const teams = db.getTeams(sku)
  const rankings = db.getRankings(sku)
  const skills = db.getSkills(sku)
  const ratings = buildRatings({ sku, matches, teams, rankings, skills })
  // Legacy rows lack an owner and cannot safely be assigned to any team or public view.
  const scouting = db.listWorkspaceScouting(ownerTeam, sku)
  const archetypes = buildArchetypes(ratings, scouting)
  const out = {
    event,
    ratings,
    archetypes,
    scouting,
    videos: db.listVideos(sku),
    media: db.listMatchMedia(sku),
    awards: db.getAwards(sku)
  }
  cache.set(key, out)
  if (cache.size > 64) cache.delete(cache.keys().next().value)
  return out
}

export function invalidate(sku = null) {
  if (sku) { for (const [key, value] of cache) if (value.event.sku === sku) cache.delete(key) }
  else cache.clear()
}
