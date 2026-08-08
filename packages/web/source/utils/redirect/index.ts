const LOCALE_SEGMENT_REGEX = /^\/(zh-CN|en-US)(\/|$)/

interface ResolvedRedirect {
  target: string
}

function withLocalePrefix(pathname: string, locale: string) {
  const normalizedPathname = pathname.startsWith('/') ? pathname : `/${pathname}`

  if (LOCALE_SEGMENT_REGEX.test(normalizedPathname)) {
    return normalizedPathname
  }

  if (normalizedPathname === '/') {
    return `/${locale}`
  }

  return `/${locale}${normalizedPathname}`
}

export function resolveSafeRedirect(redirect: string | undefined, locale: string): ResolvedRedirect | null {
  if (!redirect?.trim()) {
    return null
  }

  try {
    const url = new URL(redirect, window.location.origin)

    if (!['http:', 'https:'].includes(url.protocol)) {
      return null
    }

    if (url.origin !== window.location.origin) {
      return null
    }

    const pathname = withLocalePrefix(url.pathname, locale)

    return {
      target: `${pathname}${url.search}${url.hash}`,
    }
  } catch {
    return null
  }
}
