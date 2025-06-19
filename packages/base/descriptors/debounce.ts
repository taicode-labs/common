export function debounce(wait: number) {
  function debounce<T extends (this: any, ...args: any[]) => Promise<any>>(originalMethod: T, context: ClassMethodDecoratorContext): T {
    let timeout: number | null = null

    async function replacementMethod(this: any, ...args: any[]): Promise<any> {
      return new Promise((resolve, reject) => {
        if (timeout) clearTimeout(timeout)
        timeout = setTimeout(() => {
          originalMethod.call(this, ...args)
            .then(resolve)
            .catch(reject)
        }, wait)
      })
    }

    context.addInitializer(function () {
      const self = this as any
      self[context.name] = replacementMethod.bind(this)
    })

    return replacementMethod as T
  }

  return debounce
}
