import { newHashes } from './digest'

self.onmessage = async ({ data: file }: MessageEvent<File>) => {
  try {
    const hashes = newHashes()
    const size = 1024 * 1024
    for (let offset = 0; offset < file.size; offset += size) {
      const chunk = new Uint8Array(await file.slice(offset, offset + size).arrayBuffer())
      if (chunk.length !== Math.min(size, file.size - offset)) throw Error('文件读取不完整')
      hashes.update(chunk)
      self.postMessage({ progress: Math.floor(((offset + chunk.length) * 100) / file.size) })
    }
    self.postMessage({ values: hashes.finish() })
  } catch {
    self.postMessage({ failed: true })
  }
}
