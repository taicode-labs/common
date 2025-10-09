import React, { useState } from 'react'
import ReactDOM from 'react-dom/client'

export function App() {
  const [activeTab, setActiveTab] = useState('debounce')

  const tabs = [
    { id: 'debounce', name: 'Debounce' },
    { id: 'throttle', name: 'Throttle' },
    { id: 'cache', name: 'Cache' },
    { id: 'event', name: 'EventEmitter' }
  ]

  return (
    <div className="app">
      <header className="header">
        <h1>@taicode/common Playground</h1>
        <p>测试 @taicode/common 包的功能</p>
      </header>

      <div className="tabs">
        {tabs.map(tab => (
          <button
            key={tab.id}
            className={`tab ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.name}
          </button>
        ))}
      </div>

      <main className="main">
      </main>
    </div>
  )
}
