export type LinkedDiagram = { title: string; format: 'mermaid' | 'xml'; data: string }

export async function decodeDiagramLink(hash: string): Promise<LinkedDiagram> {
  if (hash.length > 8000 || !/^#v2\.[a-zA-Z0-9_-]+$/.test(hash)) {
    throw new Error('Invalid diagram link')
  }
  const raw = window.atob(hash.slice(4).replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0))
  const stream = new Blob([bytes]).stream().pipeThrough(new window.DecompressionStream('gzip'))
  const reader = stream.getReader()
  const decoder = new window.TextDecoder('utf-8', { fatal: true })
  let json = ''
  let length = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > 32768) {
        throw new Error('Diagram is too large')
      }
      json += decoder.decode(value, { stream: true })
    }
    json += decoder.decode()
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }

  const value: unknown = JSON.parse(json)
  if (!value || typeof value !== 'object') throw new Error('Invalid diagram data')
  const { title, format, data } = value as Partial<Record<keyof LinkedDiagram, unknown>>
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    title.length > 100 ||
    (format !== 'mermaid' && format !== 'xml') ||
    typeof data !== 'string' ||
    !data.trim()
  ) {
    throw new Error('Invalid diagram data')
  }
  return { title, format, data }
}
