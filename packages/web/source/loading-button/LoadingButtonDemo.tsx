import React, { useState } from 'react'
import { LoadingButton } from '../loading-button'

/**
 * LoadingButton 组件演示
 */
export function LoadingButtonDemo() {
  const [result, setResult] = useState<string>('')

  // 模拟异步保存操作
  const handleSave = async () => {
    setResult('正在保存...')
    await new Promise(resolve => setTimeout(resolve, 2000))
    setResult('保存成功!')
  }

  // 模拟可能失败的操作
  const handleDelete = async () => {
    setResult('正在删除...')
    await new Promise(resolve => setTimeout(resolve, 1500))
    
    // 模拟随机失败
    if (Math.random() > 0.5) {
      setResult('删除成功!')
    } else {
      setResult('删除失败!')
      throw new Error('删除失败')
    }
  }

  // 同步操作
  const handleClick = () => {
    setResult('立即点击!')
  }

  return (
    <div className="space-y-8 p-8">
      <div>
        <h2 className="text-2xl font-bold mb-4">LoadingButton 组件演示</h2>
        <p className="text-gray-600 mb-4">
          演示如何使用 LoadingButton 组件处理异步操作
        </p>
      </div>

      {/* 结果显示 */}
      {result && (
        <div className="p-4 bg-gray-100 dark:bg-gray-800 rounded-lg">
          <p className="text-sm font-medium">{result}</p>
        </div>
      )}

      {/* 基础用法 */}
      <section className="space-y-4">
        <h3 className="text-lg font-semibold">基础用法</h3>
        <div className="flex gap-3 flex-wrap">
          <LoadingButton color="blue" onClick={handleSave}>
            保存数据
          </LoadingButton>
          
          <LoadingButton color="red" onClick={handleDelete}>
            删除数据
          </LoadingButton>

          <LoadingButton color="green" onClick={handleClick}>
            同步操作
          </LoadingButton>
        </div>
      </section>

      {/* 不同样式 */}
      <section className="space-y-4">
        <h3 className="text-lg font-semibold">不同样式</h3>
        <div className="flex gap-3 flex-wrap">
          <LoadingButton color="emerald" onClick={handleSave}>
            Solid 样式
          </LoadingButton>
          
          <LoadingButton outline onClick={handleSave}>
            Outline 样式
          </LoadingButton>

          <LoadingButton plain onClick={handleSave}>
            Plain 样式
          </LoadingButton>
        </div>
      </section>

      {/* 自定义加载文本 */}
      <section className="space-y-4">
        <h3 className="text-lg font-semibold">自定义加载文本</h3>
        <div className="flex gap-3 flex-wrap">
          <LoadingButton 
            color="blue" 
            onClick={handleSave}
            loadingText="正在保存数据..."
          >
            自定义文本
          </LoadingButton>
          
          <LoadingButton 
            color="purple" 
            onClick={handleSave}
            loadingText={
              <span className="flex items-center gap-2">
                <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                  <circle 
                    className="opacity-25" 
                    cx="12" 
                    cy="12" 
                    r="10" 
                    stroke="currentColor" 
                    strokeWidth="4"
                    fill="none"
                  />
                  <path 
                    className="opacity-75" 
                    fill="currentColor" 
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  />
                </svg>
                处理中
              </span>
            }
          >
            自定义图标
          </LoadingButton>
        </div>
      </section>

      {/* 不同颜色 */}
      <section className="space-y-4">
        <h3 className="text-lg font-semibold">颜色选项</h3>
        <div className="flex gap-3 flex-wrap">
          <LoadingButton color="red" onClick={handleSave}>Red</LoadingButton>
          <LoadingButton color="orange" onClick={handleSave}>Orange</LoadingButton>
          <LoadingButton color="amber" onClick={handleSave}>Amber</LoadingButton>
          <LoadingButton color="yellow" onClick={handleSave}>Yellow</LoadingButton>
          <LoadingButton color="lime" onClick={handleSave}>Lime</LoadingButton>
          <LoadingButton color="green" onClick={handleSave}>Green</LoadingButton>
          <LoadingButton color="emerald" onClick={handleSave}>Emerald</LoadingButton>
          <LoadingButton color="teal" onClick={handleSave}>Teal</LoadingButton>
          <LoadingButton color="cyan" onClick={handleSave}>Cyan</LoadingButton>
          <LoadingButton color="sky" onClick={handleSave}>Sky</LoadingButton>
          <LoadingButton color="blue" onClick={handleSave}>Blue</LoadingButton>
          <LoadingButton color="indigo" onClick={handleSave}>Indigo</LoadingButton>
          <LoadingButton color="violet" onClick={handleSave}>Violet</LoadingButton>
          <LoadingButton color="purple" onClick={handleSave}>Purple</LoadingButton>
          <LoadingButton color="fuchsia" onClick={handleSave}>Fuchsia</LoadingButton>
          <LoadingButton color="pink" onClick={handleSave}>Pink</LoadingButton>
          <LoadingButton color="rose" onClick={handleSave}>Rose</LoadingButton>
        </div>
      </section>

      {/* 禁用状态 */}
      <section className="space-y-4">
        <h3 className="text-lg font-semibold">禁用状态</h3>
        <div className="flex gap-3 flex-wrap">
          <LoadingButton color="blue" disabled onClick={handleSave}>
            禁用按钮
          </LoadingButton>
          
          <LoadingButton 
            color="green" 
            onClick={handleSave}
            disableOnLoading={false}
          >
            加载时不禁用
          </LoadingButton>
        </div>
      </section>
    </div>
  )
}
