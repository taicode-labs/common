import Fuse from 'fuse.js'

/**
 * 一条可被模糊匹配的候选。
 *
 * `weight` 越大，同样匹配度下排序越靠前；用于「名称」比「描述」更重要这类场景。
 */
export interface FuzzyCandidate<T> {
  readonly item: T
  readonly text: string
  readonly weight?: number
}

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, '')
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
      const text = normalize(result.item.text)
      const base = result.score ?? 1
      const exact = text === keyword
        ? 0
        : text.startsWith(keyword)
          ? Math.min(base, 0.05)
          : text.includes(keyword)
            ? Math.min(base, 0.15)
            : base
      const rank = exact / Math.max(result.item.weight ?? 1, 0.01)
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
