/**
 * 把后续对象递归合并进 `target`，只针对对象类型的属性进行合并，其他类型后者覆盖前者。
 * `target` 会被原地修改，返回值仍是同一个引用。
 */
export function mergeObjectsInto<T extends object>(target: T, ...rest: Partial<T>[]): T {
    const targetRecord = target as Record<string, unknown>

    for (const source of rest) {
        const sourceRecord = source as Record<string, unknown>
        for (const key in sourceRecord) {
            if (Object.prototype.hasOwnProperty.call(sourceRecord, key)) {
                const sourceValue = sourceRecord[key]
                if (typeof sourceValue === 'object' && sourceValue !== null && !Array.isArray(sourceValue)) {
                    if (!Object.prototype.hasOwnProperty.call(targetRecord, key)) {
                        targetRecord[key] = {}
                    }
                    mergeObjectsInto(targetRecord[key] as Record<string, unknown>, sourceValue as Record<string, unknown>)
                } else {
                    targetRecord[key] = sourceValue
                }
            }
        }
    }

    return target
}
