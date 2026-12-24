import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderMaintenancePageHtml } from '../src/ui/components/maintenance/renderMaintenancePage'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const targetPath = path.resolve(__dirname, '../deploy/maintenance.html')

const html = renderMaintenancePageHtml().replace(/\r\n/g, '\n')
fs.mkdirSync(path.dirname(targetPath), { recursive: true })
fs.writeFileSync(targetPath, html, 'utf8')
console.log(`Generated ${path.relative(process.cwd(), targetPath)} (${Buffer.byteLength(html, 'utf8')} bytes)`)
