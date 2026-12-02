import { createReadStream } from 'node:fs'
import { extname } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'

const inputLimit = 32768
const urlLimit = 8000

async function main() {
  const { values, positionals } = parseArgs({
    options: {
      title: { type: 'string', default: '架构图' },
      format: { type: 'string' },
      'base-url': { type: 'string', default: 'https://hls.kskbl.com.cn' },
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: true,
  })
  if (values.help) {
    console.log('Usage: node diagram-link.mjs [--title TITLE] [--format mermaid|xml] [--base-url URL] [FILE|-]')
    return
  }
  if (positionals.length > 1) throw new Error('Pass one file or use stdin.')

  const file = positionals[0] ?? '-'
  const format = values.format ?? (['.drawio', '.xml'].includes(extname(file).toLowerCase()) ? 'xml' : 'mermaid')
  const title = values.title.trim()
  if (format !== 'mermaid' && format !== 'xml') throw new Error('Format must be mermaid or xml.')
  if (!title || title.length > 100) throw new Error('Title must contain 1–100 characters.')

  const url = new URL('/drawer/preview/', values['base-url'])
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Base URL must be an HTTP(S) address without credentials.')
  }

  const source = file === '-' ? process.stdin : createReadStream(file)
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let data = ''
  let size = 0
  for await (const chunk of source) {
    size += chunk.byteLength
    if (size > inputLimit) throw new Error('Diagram is too large. Split it into smaller diagrams.')
    data += decoder.decode(chunk, { stream: true })
  }
  data = (data + decoder.decode()).trim()
  if (!data) throw new Error('Diagram is empty.')

  const payload = Buffer.from(JSON.stringify({ title, format, data }))
  if (payload.length > inputLimit) throw new Error('Diagram is too large. Split it into smaller diagrams.')
  url.hash = 'v2.' + gzipSync(payload).toString('base64url')
  if (url.href.length > urlLimit) throw new Error('Diagram link is too long. Split it into smaller diagrams.')
  console.log(url.href)
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
