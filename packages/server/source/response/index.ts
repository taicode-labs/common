import { SuccessResponse } from '@helpers/schema'
import { ServiceErrorType, UserErrorType } from '@helpers/error'

export function createSuccessResponse<T>(data: T) {
  return { status: 'SUCCESS' as const, data, message: 'ok' } satisfies SuccessResponse
}

export function createErrorResponse(status: UserErrorType | ServiceErrorType, message: string = '') {
  return { status, message } as const
}
