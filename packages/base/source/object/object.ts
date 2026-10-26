/**
 * 递归合并对象，只针对对象类型的属性进行合并，其他类型后者覆盖前者
 */
export function objectMerge<T extends object>(target: T, ...rest: Partial<T>[]): T {
    for (const source of rest) {
        for (const key in source) {
            if (Object.prototype.hasOwnProperty.call(source, key)) {
                if (typeof source[key] === 'object' && source[key] !== null && !Array.isArray(source[key])) {
                    if (!Object.prototype.hasOwnProperty.call(target, key)) {
                        (target as any)[key] = {}
                    }
                    objectMerge((target as any)[key], (source as any)[key])
                } else {
                    (target as any)[key] = source[key]
                }
            }
        }
    }

    return target
}

export function ObjectKeys<T extends object>(obj: T): (keyof T)[] {
    return Object.keys(obj) as (keyof T)[]
}

export function ObjectValues<T extends object>(obj: T): T[keyof T][] {
    return Object.values(obj) as T[keyof T][]
}
