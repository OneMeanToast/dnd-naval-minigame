/** Optional bundled GLB replacement by formation archetype. Leave empty for procedural models.
 * Place GLBs under public/assets, then map e.g. line: '/assets/kryn-line.glb'.
 * Keys can be faction-qualified (kryn:line) or archetype-only. No rules depend on assets.
 * Models should face +X and fit a 1.3 × 1.3 hex; apply authoring scale before export.
 */
export const MODEL_ASSETS:Record<string,string>={};
