/**
 * TODO: Update this component to use your client-side framework's link
 * component. We've provided examples of how to do this for Next.js, Remix, and
 * Inertia.js in the Catalyst documentation:
 *
 * https://catalyst.tailwindui.com/docs#client-side-router-integration
 */

import React, { forwardRef } from 'react'
import * as Headless from '@headlessui/react'
import { useCatalystConfig } from '../catalyst-config/catalyst-config'

export const Link = forwardRef(function Link(
  props: {
    href: string
    as?: React.ElementType
  } & React.ComponentPropsWithoutRef<'a'>,
  ref: React.ForwardedRef<HTMLAnchorElement>
) {
  const params = { ...props }
  const { link = {} } = useCatalystConfig()

  if (link.defaultAs && params.as == undefined) {
    params.as = link.defaultAs
  }

  if (link.forceAs) {
    params.as = link.forceAs
  }

  if (!params.as) {
    params.as = 'a'
  }

  const { as: Component, ...restProps } = params

  return (
    <Headless.DataInteractive>
      <Component {...params} ref={ref} />
    </Headless.DataInteractive>
  )
})
