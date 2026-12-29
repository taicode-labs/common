export interface HttpErrorRequest {
  readonly method: string
  readonly url: string
}

export interface HttpErrorOptions {
  readonly status: number
  readonly code: string | undefined
  readonly body: unknown
  readonly request: HttpErrorRequest
}

/**
 * Structured transport failure shared by generated HTTP clients.
 *
 * The error keeps response facts only. Navigation, session recovery and localized copy
 * are application policy and belong to `defineApp({ runtime: { error } }).policy`.
 */
export class HttpError extends Error {
  readonly status: number
  readonly code: string | undefined
  readonly body: unknown
  readonly request: HttpErrorRequest

  constructor(init: HttpErrorOptions) {
    super(messageOf(init))
    this.name = 'HttpError'
    this.status = init.status
    this.code = init.code
    this.body = init.body
    this.request = init.request
  }
}

export function isHttpError(error: unknown): error is HttpError {
  return error instanceof HttpError
}

/**
 * Translate every non-2xx response into a structured transport error.
 *
 * The interceptor deliberately does not navigate, toast or localize. Those rules are
 * cross-page policy and live at the application composition root.
 */
export async function throwOnHttpError(response: Response, request: Request): Promise<Response> {
  if (response.ok) return response

  const body = await readBody(response)
  throw new HttpError({
    status: response.status,
    code: codeOf(body),
    body,
    request: { method: request.method, url: request.url },
  })
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text()
  if (text === '') return undefined
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

function codeOf(body: unknown): string | undefined {
  const code = (body as { status?: unknown } | null | undefined)?.status
  return typeof code === 'string' ? code : undefined
}

function messageOf(init: HttpErrorOptions): string {
  const message = (init.body as { message?: unknown } | null | undefined)?.message
  if (typeof message === 'string' && message !== '') return message
  return `HTTP ${init.status}`
}
