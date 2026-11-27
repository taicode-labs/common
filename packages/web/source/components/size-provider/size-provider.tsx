import clsx from 'clsx'
import React, { useRef, useState, useEffect, type ReactNode } from 'react'

export interface SizeProviderProps {
  className?: string
  render?: (width: number, height: number) => ReactNode
  children?: (width: number, height: number) => ReactNode
}

export const SizeProvider: React.FC<SizeProviderProps> = (props) => {
  const { children, className } = props

  const [width, setWidth] = useState(0)
  const [height, setHeight] = useState(0)

  const sizeRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect
        setWidth(width)
        setHeight(height)
      }
    })

    if (sizeRef.current) {
      resizeObserver.observe(sizeRef.current)
    }

    return () => {
      if (sizeRef.current) {
        // eslint-disable-next-line react-hooks/exhaustive-deps
        resizeObserver.unobserve(sizeRef.current)
      }
    }
  }, [])

  const render = props.render || children || null

  return (
    <div className={clsx(className, 'relative w-full h-full overflow-hidden isolate')}>
      <div ref={sizeRef} className='absolute flex-shrink-0 w-full h-full z-0 opacity-0'>SizeProvider</div>
      <div className='absolute w-full h-full z-1'>
        {render?.(width, height)}
      </div>
    </div>
  )
}
