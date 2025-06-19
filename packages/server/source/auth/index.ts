import { ServiceError, ServiceErrorType, UserError, UserErrorType } from '@helpers/error'
import { parseRoleToken, TokenData } from '@helpers/token'
import { getUser, ModelResponse, verifyPermission, VerifyPermissionData } from 'clients/account'

export type RequestUser = ModelResponse['user'] & TokenData

export async function getUserFromToken(token: string): Promise<RequestUser> {
  const [userResponse, userError] = await getUser({
    headers: { Authorization: `Bearer ${token}` }
  }).result()

  if (userError != null) {
    throw new ServiceError(userError)
  }

  if (userResponse.error) {
    if (userResponse.response.status >= 500) {
      throw new ServiceError(
        userResponse.error,
        userResponse.error.status as ServiceErrorType
      )
    }

    if (userResponse.response.status >= 400) {
      throw new UserError(
        userResponse.error.status as UserErrorType,
        userResponse.error.message
      )
    }

    throw new ServiceError(userResponse.error)
  }

  const [tokenInfo, error] = await parseRoleToken(token).result()
  if (error != null) throw new ServiceError(error)

  if (tokenInfo?.data.role === 'Guest') {
    return {
      ...userResponse.data.data,
      role: 'Guest',
      id: tokenInfo.data.guestId,
      guestId: tokenInfo.data.guestId,
    }
  }

  return { ...userResponse.data.data, role: 'Agent' }
}

export type PermissionAction = Omit<VerifyPermissionData['body'], 'service'>
export async function checkPermissionFromToken(token: string, action: PermissionAction): Promise<'Allow' | 'Deny'> {
  const [verifyResponse, verifyError] = await verifyPermission({
    headers: { Authorization: `Bearer ${token}` },
    body: { service: 'taim', ...action }
  }).result()

  if (verifyError != null) {
    throw new ServiceError(verifyError)
  }

  if (verifyResponse.error) {
    if (verifyResponse.response.status >= 500) {
      throw new ServiceError(
        verifyResponse.error,
        verifyResponse.error.status as ServiceErrorType
      )
    }
    if (verifyResponse.response.status >= 400) {
      throw new UserError(
        verifyResponse.error.status as UserErrorType,
        verifyResponse.error.message
      )
    }

    throw new ServiceError(verifyResponse.error)
  }

  return verifyResponse.data.data
}
