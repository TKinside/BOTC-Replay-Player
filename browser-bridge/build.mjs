import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'
import { build as esbuild } from 'esbuild'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const srcDir = path.join(__dirname, 'src')
const distDir = path.join(__dirname, 'dist')
const extDistDir = path.join(distDir, 'extension')
const versionFilePath = path.join(srcDir, 'extension', 'version.ts')

function readVersions() {
  const source = fs.readFileSync(versionFilePath, 'utf8')
  const extMatch = /EXTENSION_VERSION\s*=\s*['"]([^'"]+)['"]/.exec(source)
  const usMatch = /USERSCRIPT_VERSION\s*=\s*['"]([^'"]+)['"]/.exec(source)
  if (!extMatch?.[1] || !usMatch?.[1]) {
    throw new Error(`Failed to parse versions from ${versionFilePath}`)
  }
  return {
    extensionVersion: extMatch[1].trim(),
    userscriptVersion: usMatch[1].trim(),
  }
}

function buildUserscriptHeader(userscriptVersion) {
  return `// ==UserScript==
// @name         说书人手札 · 魔典联动记录仪
// @namespace    https://botc-replayer.top/
// @version      ${userscriptVersion}
// @description  将 botcgrimoire.top 说书人魔典的开局快照、日夜切换、投票、标记变动与私聊记录实时同步到说书人手札
// @match        https://botcgrimoire.top/*
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      127.0.0.1
// @connect      localhost
// @connect      botc-replayer.top
// @run-at       document-idle
// ==/UserScript==
`
}

function toLf(text) {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

function writeLfFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const normalized = toLf(content)
  fs.writeFileSync(filePath, normalized, 'utf8')
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function buildZipBuffer(entries) {
  const localParts = []
  const centralParts = []
  let offset = 0

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8')
    const rawData = entry.data
    const compressed = zlib.deflateRawSync(rawData, { level: 9 })
    const crc = crc32(rawData)

    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4) // version needed
    localHeader.writeUInt16LE(0x0800, 6) // UTF-8 flag
    localHeader.writeUInt16LE(8, 8) // deflate
    localHeader.writeUInt16LE(0, 10) // mod time
    localHeader.writeUInt16LE(0x5421, 12) // fixed mod date for reproducible zip
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(compressed.length, 18)
    localHeader.writeUInt32LE(rawData.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28)

    localParts.push(localHeader, nameBuf, compressed)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4) // version made by
    centralHeader.writeUInt16LE(20, 6) // version needed
    centralHeader.writeUInt16LE(0x0800, 8) // UTF-8 flag
    centralHeader.writeUInt16LE(8, 10) // deflate
    centralHeader.writeUInt16LE(0, 12)
    centralHeader.writeUInt16LE(0x5421, 14)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(compressed.length, 20)
    centralHeader.writeUInt32LE(rawData.length, 24)
    centralHeader.writeUInt16LE(nameBuf.length, 28)
    centralHeader.writeUInt16LE(0, 30)
    centralHeader.writeUInt16LE(0, 32)
    centralHeader.writeUInt16LE(0, 34)
    centralHeader.writeUInt16LE(0, 36)
    centralHeader.writeUInt32LE(0, 38)
    centralHeader.writeUInt32LE(offset, 42)

    centralParts.push(centralHeader, nameBuf)
    offset += localHeader.length + nameBuf.length + compressed.length
  }

  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralSize, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...localParts, ...centralParts, eocd])
}

async function bundleToMemory(entryFile, format) {
  const result = await esbuild({
    entryPoints: [entryFile],
    bundle: true,
    write: false,
    format,
    platform: 'browser',
    target: ['es2022'],
    charset: 'utf8',
    legalComments: 'none',
    logLevel: 'silent',
  })
  const first = result.outputFiles[0]
  if (!first) {
    throw new Error(`No output produced for ${entryFile}`)
  }
  return toLf(first.text)
}

function syncSourceIfChanged(filePath, content) {
  const normalized = toLf(content)
  const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : ''
  if (existing !== normalized) {
    fs.writeFileSync(filePath, normalized, 'utf8')
  }
}

async function main() {
  const { extensionVersion, userscriptVersion } = readVersions()
  fs.rmSync(distDir, { recursive: true, force: true })
  fs.mkdirSync(extDistDir, { recursive: true })

  const extensionEntries = [
    {
      entry: path.join(srcDir, 'extension', 'grimoireMainProbe.ts'),
      outfile: path.join(extDistDir, 'grimoire-main-probe.js'),
      format: 'iife',
    },
    {
      entry: path.join(srcDir, 'extension', 'grimoireContent.ts'),
      outfile: path.join(extDistDir, 'grimoire-content.js'),
      format: 'iife',
    },
    {
      entry: path.join(srcDir, 'extension', 'folioContent.ts'),
      outfile: path.join(extDistDir, 'folio-content.js'),
      format: 'iife',
    },
    {
      entry: path.join(srcDir, 'extension', 'background.ts'),
      outfile: path.join(extDistDir, 'background.js'),
      format: 'esm',
    },
    {
      entry: path.join(srcDir, 'extension', 'popup.ts'),
      outfile: path.join(extDistDir, 'popup.js'),
      format: 'iife',
    },
    {
      entry: path.join(srcDir, 'extension', 'sidepanel.ts'),
      outfile: path.join(extDistDir, 'sidepanel.js'),
      format: 'iife',
    },
  ]

  for (const item of extensionEntries) {
    const code = await bundleToMemory(item.entry, item.format)
    writeLfFile(item.outfile, code)
  }

  const manifestSrcPath = path.join(srcDir, 'extension', 'manifest.json')
  const manifestObj = JSON.parse(fs.readFileSync(manifestSrcPath, 'utf8'))
  manifestObj.version = extensionVersion
  const manifestText = `${JSON.stringify(manifestObj, null, 2)}\n`
  syncSourceIfChanged(manifestSrcPath, manifestText)
  writeLfFile(path.join(extDistDir, 'manifest.json'), manifestText)

  const popupSrcPath = path.join(srcDir, 'extension', 'popup.html')
  const popupRaw = fs.readFileSync(popupSrcPath, 'utf8')
  const popupSynced = popupRaw.replace(
    /(id="ext-version">)[^<]*(<)/,
    `$1v${extensionVersion}$2`,
  )
  if (!popupSynced.includes(`id="ext-version">v${extensionVersion}<`)) {
    throw new Error(`Failed to sync version text in ${popupSrcPath}`)
  }
  syncSourceIfChanged(popupSrcPath, popupSynced)
  writeLfFile(path.join(extDistDir, 'popup.html'), popupSynced)

  const sidepanelSrcPath = path.join(srcDir, 'extension', 'sidepanel.html')
  writeLfFile(
    path.join(extDistDir, 'sidepanel.html'),
    fs.readFileSync(sidepanelSrcPath, 'utf8'),
  )

  const guideSrcPath = path.join(srcDir, 'extension', '使用说明.txt')
  const guideRaw = fs.readFileSync(guideSrcPath, 'utf8')
  const guideSynced = guideRaw.replace(
    /（v\d+\.\d+\.\d+）/,
    `（v${extensionVersion}）`,
  )
  syncSourceIfChanged(guideSrcPath, guideSynced)
  writeLfFile(path.join(extDistDir, '使用说明.txt'), guideSynced)

  const userscriptBody = await bundleToMemory(
    path.join(srcDir, 'userscript', 'index.ts'),
    'iife',
  )
  const userscriptOut = path.join(distDir, 'botc-grimoire-bridge.user.js')
  writeLfFile(
    userscriptOut,
    `${buildUserscriptHeader(userscriptVersion)}\n${userscriptBody}`,
  )

  const generatedFiles = [
    ...extensionEntries.map((e) => e.outfile),
    path.join(extDistDir, 'manifest.json'),
    path.join(extDistDir, 'popup.html'),
    path.join(extDistDir, 'sidepanel.html'),
    path.join(extDistDir, '使用说明.txt'),
    userscriptOut,
  ]

  const zipEntries = fs
    .readdirSync(extDistDir)
    .sort()
    .map((fileName) => ({
      name: `botc-grimoire-bridge-extension/${fileName}`,
      data: fs.readFileSync(path.join(extDistDir, fileName)),
    }))
  const extZipOut = path.join(distDir, 'botc-grimoire-bridge-extension.zip')
  fs.writeFileSync(extZipOut, buildZipBuffer(zipEntries))
  generatedFiles.push(extZipOut)

  for (const file of generatedFiles) {
    const stat = fs.statSync(file)
    const rel = path.relative(__dirname, file).replace(/\\/g, '/')
    console.log(`[browser-bridge] built ${rel} (${stat.size} bytes)`)
  }
}

main().catch((err) => {
  console.error('[browser-bridge] build failed:', err)
  process.exit(1)
})
