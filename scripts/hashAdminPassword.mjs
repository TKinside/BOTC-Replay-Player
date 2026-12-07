#!/usr/bin/env node
import crypto from 'node:crypto'
import readline from 'node:readline'

const SCRYPT_N = 16384
const SCRYPT_R = 8
const SCRYPT_P = 1
const SCRYPT_KEY_LEN = 64

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const key = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 32 * 1024 * 1024,
  })
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${key.toString('hex')}`
}

async function readStdin() {
  const chunks = []
  for await (const chunk of process.stdin) {
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '')
}

async function promptPassword() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stderr,
  })
  try {
    return await new Promise((resolve) => {
      rl.question('请输入管理员密码（至少 8 位）: ', (answer) => {
        resolve(answer)
      })
    })
  } finally {
    rl.close()
  }
}

async function main() {
  const args = process.argv.slice(2)
  let password = ''

  if (args.includes('--stdin')) {
    password = await readStdin()
  } else if (args.length > 0 && !args[0].startsWith('-')) {
    console.error('提示：直接通过命令行参数传密码可能留在历史记录中，建议使用 --stdin 或交互输入。')
    password = args[0]
  } else {
    password = await promptPassword()
  }

  if (!password || password.length < 8) {
    console.error('错误：密码长度至少需要 8 个字符。')
    process.exit(1)
  }

  console.log(`ADMIN_PASSWORD_HASH=${hashPassword(password)}`)
}

void main()
