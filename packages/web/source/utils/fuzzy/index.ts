import Fuse from 'fuse.js'

/**
 * 一条可被模糊匹配的候选。
 *
 * `weight` 越大，同样匹配度下排序越靠前；用于「名称」比「描述」更重要这类场景。
 */
export interface FuzzyCandidate<T> {
  readonly item: T
  readonly text: string
  /**
   * 单独参与确定性排序的字段（如显示名、slug、描述）。
   *
   * 只给一个拼好的 `text` 时，「GPT-4o」和「gpt-4o-mini」都会命中包含关系，
   * 无法区分哪个是精确命中。把字段拆开可以稳定地把完全匹配放在最前面。
   */
  readonly fields?: readonly string[]
  readonly weight?: number
}

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, '')
}

/** 单字段命中等级：完全相同 0，前缀 0.04，包含 0.12；未命中返回 undefined */
function fieldScore(field: string, keyword: string): number | undefined {
  const normalized = normalize(field)
  if (normalized === keyword) return 0
  if (normalized.startsWith(keyword)) return 0.04
  if (normalized.includes(keyword)) return 0.12
  return undefined
}

/**
 * 本地模糊匹配。
 *
 * 先给「完全相同 / 前缀 / 包含」这三种确定性命中最高优先级，再交给 Fuse 处理
 * 拼写误差；这样中文短词和英文缩写都不会被 Fuse 的位置评分压到后面。
 */
export function createFuzzySearch<T>(candidates: readonly FuzzyCandidate<T>[]) {
  const fuse = new Fuse(candidates, {
    keys: ['text'],
    includeScore: true,
    threshold: 0.6,
    ignoreLocation: true,
    minMatchCharLength: 1,
  })

  return (query: string): T[] => {
    const keyword = normalize(query)
    if (keyword === '') return candidates.map(candidate => candidate.item)

    const scored = new Map<T, number>()
    for (const result of fuse.search(query.trim())) {
      let best: number | undefined
      for (const field of result.item.fields ?? []) {
        const score = fieldScore(field, keyword)
        if (score !== undefined && (best === undefined || score < best)) best = score
      }
      const fallback = fieldScore(result.item.text, keyword)
      if (fallback !== undefined && (best === undefined || fallback < best)) best = fallback
      const rank = (best ?? result.score ?? 1) / Math.max(result.item.weight ?? 1, 0.01)
      const previous = scored.get(result.item.item)
      if (previous === undefined || rank < previous) scored.set(result.item.item, rank)
    }

    // Fuse 的匹配窗口对极短中文词偶尔会漏，包含关系直接补一遍
    for (const candidate of candidates) {
      if (scored.has(candidate.item)) continue
      if (normalize(candidate.text).includes(keyword)) {
        scored.set(candidate.item, 0.2 / Math.max(candidate.weight ?? 1, 0.01))
      }
    }

    return [...scored.entries()]
      .sort((left, right) => left[1] - right[1])
      .map(([item]) => item)
  }
}
