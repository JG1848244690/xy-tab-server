import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { Button } from '@/components/ui/button'
import { decodeDiagramLink, type LinkedDiagram } from './diagram-link'
import '@/styles/globals.css'

const editorOrigin = 'https://embed.diagrams.net'
const editorUrl = editorOrigin + '/?embed=1&proto=json&spin=1&libraries=1&noExitBtn=1'

function downloadDiagram(title: string, xml: string) {
  const name = title.replace(/[^\p{L}\p{N}_ -]/gu, '_') || 'diagram'
  const url = window.URL.createObjectURL(new Blob([xml], { type: 'application/xml' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name + '.drawio'
  link.click()
  window.setTimeout(() => window.URL.revokeObjectURL(url), 1000)
}

function DrawioEditor({ diagram, onRetry }: { diagram: LinkedDiagram; onRetry: () => void }) {
  const iframe = useRef<ComponentRef<'iframe'>>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    const timeout = window.setTimeout(() => setStatus('error'), 30000)
    function handleMessage(event: MessageEvent) {
      if (event.origin !== editorOrigin || event.source !== iframe.current?.contentWindow) return
      if (typeof event.data !== 'string') return
      let message
      try {
        message = JSON.parse(event.data)
      } catch {
        return
      }
      if (!message || typeof message !== 'object') return

      if (message.event === 'init') {
        const source =
          diagram.format === 'xml'
            ? { xml: diagram.data }
            : { descriptor: { format: 'mermaid', data: diagram.data, wrap: false } }
        iframe.current?.contentWindow?.postMessage(
          JSON.stringify({ action: 'load', title: diagram.title, fit: true, ...source }),
          editorOrigin
        )
      }
      if (message.event === 'load' || message.error) {
        window.clearTimeout(timeout)
        setStatus(message.error ? 'error' : 'ready')
      }
      if (
        (message.event === 'save' || (message.event === 'export' && message.format === 'xml')) &&
        typeof message.xml === 'string' &&
        message.xml
      ) {
        downloadDiagram(diagram.title, message.xml)
      }
    }
    window.addEventListener('message', handleMessage)
    return () => {
      window.removeEventListener('message', handleMessage)
      window.clearTimeout(timeout)
    }
  }, [diagram])

  return (
    <main className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <h1 className="break-words text-xl font-semibold">{diagram.title}</h1>
          <p className="text-xs text-muted-foreground">下载 .drawio 文件可保留本次编辑。</p>
        </div>
        <Button
          disabled={status !== 'ready'}
          variant="outline"
          onClick={() => {
            iframe.current?.contentWindow?.postMessage(
              JSON.stringify({ action: 'export', format: 'xml' }),
              editorOrigin
            )
          }}
        >
          下载 .drawio
        </Button>
      </header>
      {status === 'loading' && (
        <p role="status" className="px-4 py-2 text-sm text-muted-foreground">
          正在加载 draw.io 编辑器和图纸…
        </p>
      )}
      {status === 'error' && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm text-destructive"
        >
          <p>图纸加载失败。请检查能否访问 draw.io，或让 Agent 检查图纸内容。</p>
          <Button variant="outline" size="sm" onClick={onRetry}>
            重新加载
          </Button>
        </div>
      )}
      <iframe
        ref={iframe}
        src={editorUrl}
        title="draw.io 编辑器"
        referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin allow-downloads"
        className="min-h-0 w-full flex-1 border-0"
      />
    </main>
  )
}

const root = createRoot(document.getElementById('root')!)
let currentLoad = 0

async function showDiagram() {
  const load = ++currentLoad
  root.render(
    <p role="status" className="px-5 py-6 text-muted-foreground">
      正在打开画板…
    </p>
  )
  try {
    const diagram = await decodeDiagramLink(window.location.hash)
    if (load !== currentLoad) return
    root.render(<DrawioEditor key={load} diagram={diagram} onRetry={() => void showDiagram()} />)
  } catch {
    if (load !== currentLoad) return
    root.render(
      <main className="space-y-2 px-5 py-6">
        <h1 className="text-xl font-semibold">无法打开画板</h1>
        <p className="text-muted-foreground">请复制 Agent 返回的完整链接，再用新版浏览器打开。</p>
      </main>
    )
  }
}

window.addEventListener('hashchange', () => void showDiagram())
void showDiagram()
