#!/usr/bin/env node
/**
 * Thêm 1 địa điểm vào src/data/places.ts rồi tự động git add → commit → push.
 * Các trường nhập giống form "Thêm địa điểm" trong Admin (AdminScreen).
 *
 *   npm run place:add                 # hỏi từng trường, thêm vào code, commit và push
 *   npm run place:add -- --dry-run    # chỉ in dòng sẽ thêm, không ghi file, không git
 *   npm run place:add -- --no-push    # thêm + commit, không push
 *   npm run place:add -- --no-git     # chỉ thêm vào code (không add/commit/push)
 *   npm run place:add -- --test       # chạy `npm test` trước khi commit (lỗi → hoàn tác)
 *   npm run place:add -- --yes        # bỏ bước hỏi xác nhận cuối
 *   npm run place:add -- --no-pull    # không git pull --rebase trước khi thêm
 *
 * Chỉ cần Node (không cần cài thêm gói). Tên file ảnh / đường dẫn ảnh trên máy sẽ được
 * copy vào public/places/<MÃ>.<đuôi> và commit cùng.
 */
import { readFileSync, writeFileSync, existsSync, copyFileSync, statSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { dirname, join, extname, resolve } from 'node:path'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const REL_PLACES = 'src/data/places.ts'
const PLACES_TS = join(ROOT, REL_PLACES)
const IMG_DIR = join(ROOT, 'public', 'places')

const TYPES = [
  ['attraction', 'Tham quan'], ['food', 'Ăn uống'], ['cafe', 'Cà phê'], ['museum', 'Bảo tàng'],
  ['nature', 'Thiên nhiên'], ['market', 'Chợ'], ['lodging', 'Lưu trú'],
]
const ID_PREFIX = { attraction: 'SP', nature: 'SP', museum: 'SP', food: 'AM', cafe: 'CF', lodging: 'NN', market: 'CH' }
const INDOOR_DEFAULT = new Set(['food', 'cafe', 'lodging', 'museum'])
const MOODS = [['calm', 'Bình yên'], ['adventure', 'Phiêu lưu'], ['nostalgia', 'Hoài niệm'], ['energy', 'Sôi động']]
const GROUPS = [['solo', 'Một mình'], ['couple', 'Cặp đôi'], ['friends', 'Nhóm bạn'], ['family', 'Gia đình']]
const TIMES = [['morning', 'Sáng'], ['afternoon', 'Chiều'], ['evening', 'Tối'], ['any', 'Cả ngày']]

// ── tham số dòng lệnh ─────────────────────────────────────────────────────
const argv = process.argv.slice(2)
const flag = (n) => argv.includes(n)
if (flag('--help') || flag('-h')) {
  const doc = readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]
  console.log(doc.split('\n').slice(2).map((l) => l.replace(/^ \* ?/, '')).join('\n'))
  process.exit(0)
}
const DRY = flag('--dry-run'), NO_GIT = flag('--no-git') || DRY, NO_PUSH = flag('--no-push'), RUN_TEST = flag('--test'), YES = flag('--yes'), NO_PULL = flag('--no-pull')

// ── tiện ích ──────────────────────────────────────────────────────────────
const c = (n, s) => (process.stdout.isTTY ? `\x1b[${n}m${s}\x1b[0m` : s)
const bold = (s) => c(1, s), dim = (s) => c(2, s), green = (s) => c(32, s), red = (s) => c(31, s), yellow = (s) => c(33, s)
const REQ = bold(red('[BẮT BUỘC]'))
const fail = (msg) => { console.error(red('✗ ' + msg)); process.exit(1) }

const git = (args, opts = {}) =>
  execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...opts }).trim()
const tryGit = (args) => { try { return git(args) } catch { return null } }
const gitErr = (e) => String(e?.stderr || e?.message || e).trim()

const rl = createInterface({ input: process.stdin })
const lines = rl[Symbol.asyncIterator]()
async function ask(q, def = '') {
  process.stdout.write(`${q}${def !== '' ? dim(` [${def}]`) : ''}: `)
  const { value, done } = await lines.next()
  if (done) { console.log(); throw new Error('Hết dữ liệu nhập (stdin đã đóng).') }
  const v = String(value).trim()
  return v === '' ? String(def) : v
}
async function askRequired(q) {
  for (;;) { const v = await ask(`${REQ} ${bold(q)}`); if (v) return v; console.log(red('  ✗ Mục này bắt buộc, không được để trống.')) }
}
/** Chọn 1 mục: gõ số hoặc giá trị. */
async function pickOne(label, options, defValue) {
  console.log(label)
  options.forEach(([v, t], i) => console.log(`  ${i + 1}) ${v}${t ? dim(' — ' + t) : ''}`))
  for (;;) {
    const a = (await ask('Chọn số', String(options.findIndex(([v]) => v === defValue) + 1))).toLowerCase()
    const byNum = options[Number(a) - 1], byVal = options.find(([v]) => v === a)
    if (byNum || byVal) return (byNum || byVal)[0]
    console.log(red('  Lựa chọn không hợp lệ.'))
  }
}
/** Chọn nhiều mục: "1,3" hoặc "all". Enter = mặc định. */
async function pickMany(label, options, defValues) {
  console.log(label)
  options.forEach(([v, t], i) => console.log(`  ${i + 1}) ${v} ${dim('— ' + t)}`))
  const defStr = defValues.length === options.length ? 'all' : defValues.map((v) => options.findIndex(([x]) => x === v) + 1).join(',')
  for (;;) {
    const a = (await ask('Chọn số (cách nhau dấu phẩy, "all" = tất cả)', defStr)).toLowerCase()
    if (a === 'all') return options.map(([v]) => v)
    const picked = [...new Set(a.split(/[,\s]+/).filter(Boolean).map((x) => options[Number(x) - 1]?.[0] ?? options.find(([v]) => v === x)?.[0]))]
    if (picked.length && picked.every(Boolean)) return picked
    console.log(red('  Lựa chọn không hợp lệ.'))
  }
}
async function askYesNo(q, def) {
  for (;;) {
    const a = (await ask(`${q} (y/n)`, def ? 'y' : 'n')).toLowerCase()
    if (/^(y|yes|c|có)$/.test(a)) return true
    if (/^(n|no|k|không)$/.test(a)) return false
  }
}
/** "50000" "50.000" "150,000" "50k" "1,5tr" → số VND; không hợp lệ → null */
function parseVnd(s) {
  const t = s.toLowerCase().replace(/\s/g, '')
  const m = t.match(/^(\d+(?:[.,]\d+)?)(k|tr|triệu)?$/)
  if (!m) return null
  if (m[2]) return Math.round(parseFloat(m[1].replace(',', '.')) * (m[2] === 'k' ? 1e3 : 1e6))
  return /^\d{1,3}([.,]\d{3})+$/.test(m[1]) || /^\d+$/.test(m[1]) ? parseInt(m[1].replace(/[.,]/g, ''), 10) : null
}

// ── kiểm tra git + lấy bản mới nhất (tránh trùng mã khi nhiều người cùng thêm) ──
let branch = ''
if (!NO_GIT) {
  if (tryGit(['rev-parse', '--is-inside-work-tree']) !== 'true')
    fail('Thư mục này chưa phải repo git. Chạy `git init` + `git remote add origin <URL>` trước, hoặc dùng --no-git.')
  branch = tryGit(['rev-parse', '--abbrev-ref', 'HEAD']) || ''
  if (git(['status', '--porcelain', '--', REL_PLACES]))
    fail(`${REL_PLACES} đang có thay đổi chưa commit. Hãy commit hoặc hoàn tác chúng trước để script không commit nhầm.`)
  if (!NO_PULL && tryGit(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'])) {
    process.stdout.write(dim('Đang lấy bản mới nhất từ GitHub (git pull --rebase) … '))
    try { git(['pull', '--rebase', '--autostash']); console.log(green('ok')) }
    catch (e) {
      try { git(['rebase', '--abort']) } catch { /* không ở trong rebase */ }
      console.log(yellow('không được (offline/xung đột?) — vẫn tiếp tục với bản hiện có.'))
    }
  }
}

// ── đọc dữ liệu hiện có ───────────────────────────────────────────────────
if (!existsSync(PLACES_TS)) fail(`Không thấy ${REL_PLACES}. Hãy chạy script trong thư mục dự án SapaSense.`)
const src = readFileSync(PLACES_TS, 'utf8')
const EOL = src.includes('\r\n') ? '\r\n' : '\n'
const existingIds = [...src.matchAll(/\bid:\s*"([A-Z]+)(\d+)"/g)].map((m) => ({ prefix: m[1], n: +m[2], id: m[1] + m[2] }))
const existingNames = new Set([...src.matchAll(/\bname:\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`).toLowerCase()))
const areaCount = new Map()
for (const m of src.matchAll(/\barea:\s*"((?:[^"\\]|\\.)*)"/g)) { const a = JSON.parse(`"${m[1]}"`); areaCount.set(a, (areaCount.get(a) || 0) + 1) }
const areas = [...areaCount.entries()].sort((a, b) => b[1] - a[1]).map(([a]) => a)

const arrStart = src.indexOf('const RAW_PLACES')
const closeRe = /^\]/gm; closeRe.lastIndex = arrStart
const closeIdx = arrStart >= 0 ? closeRe.exec(src)?.index ?? -1 : -1
if (closeIdx < 0) fail('Không tìm thấy mảng RAW_PLACES trong places.ts (cấu trúc file đã đổi?).')

// ── nhập thông tin ────────────────────────────────────────────────────────
console.log(bold('\n➕ Thêm địa điểm mới'))
console.log(`   ${REQ} chỉ có 3 mục: ${bold('Tên')}, ${bold('Vĩ độ')}, ${bold('Kinh độ')}.`)
console.log(dim('   Các mục còn lại: Enter = dùng giá trị mặc định trong [ ] hoặc bỏ trống.\n'))

const name = await askRequired('Tên')
if (existingNames.has(name.toLowerCase()) && !(await askYesNo(yellow('  ⚠ Đã có địa điểm trùng tên. Vẫn thêm?'), false))) { rl.close(); fail('Đã huỷ.') }

console.log('\nKhu vực:')
areas.forEach((a, i) => console.log(`  ${i + 1}) ${a}`))
const areaIn = await ask('Chọn số hoặc gõ tên khu vực mới', 'Khác')
const area = /^\d+$/.test(areaIn) && areas[Number(areaIn) - 1] ? areas[Number(areaIn) - 1] : areaIn

let lat, lng
for (;;) {
  const a = await ask(`\n${REQ} ${bold('Vĩ độ (lat)')} — hoặc dán luôn cặp "lat, lng" copy từ Google Maps`)
  const pair = a.match(/^(-?\d+\.\d+)\s*[,;]\s*(-?\d+\.\d+)$/) || a.match(/^(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)$/)
  if (pair) { lat = +pair[1]; lng = +pair[2] }
  else { lat = Number(a.replace(',', '.')); lng = Number((await ask(`${REQ} ${bold('Kinh độ (lng)')}`)).replace(',', '.')) }
  if (!a || !Number.isFinite(lat) || !Number.isFinite(lng)) { console.log(red('  ✗ Toạ độ bắt buộc và phải là số hợp lệ (vd 22.3361 và 103.8438).')); continue }
  break
}

const type = await pickOne('\nLoại:', TYPES, 'attraction')

// Sinh mã: tiền tố theo loại + số lớn nhất hiện có + 1 (vd SP033)
const prefix = ID_PREFIX[type]
const id = prefix + String(Math.max(0, ...existingIds.filter((e) => e.prefix === prefix).map((e) => e.n)) + 1).padStart(3, '0')
console.log(dim(`  → Mã địa điểm: ${id}`))

console.log()
let cost
for (;;) { const a = await ask('Chi phí (VND, 0 = miễn phí; nhận "50000", "50.000", "50k", "1,5tr")', '0'); cost = parseVnd(a); if (cost != null) break; console.log(red('  Số tiền không hợp lệ.')) }
let duration
for (;;) { const a = Number(await ask('Thời gian tham quan (phút)', '60')); if (Number.isFinite(a) && a > 0) { duration = Math.round(a); break } console.log(red('  Nhập số phút > 0.')) }
const indoor = await askYesNo('Địa điểm trong nhà?', INDOOR_DEFAULT.has(type))
const desc = await ask('Mô tả')
const tip = await ask('Mẹo nhỏ')
const imgIn = (await ask('Ảnh (URL, tên file trong public/places/, hoặc đường dẫn file trên máy; Enter = public/places/' + id + '.webp)')).replace(/^["']|["']$/g, '')
const imgCredit = await ask('Nguồn / tác giả ảnh')
const badges = (await ask('Badges (cách nhau dấu phẩy)')).split(',').map((s) => s.trim()).filter(Boolean)
console.log()
const moods = await pickMany('Tâm trạng phù hợp:', MOODS, MOODS.map(([v]) => v))
console.log()
const groups = await pickMany('Nhóm phù hợp:', GROUPS, GROUPS.map(([v]) => v))
console.log()
const timeOfDay = await pickMany('Thời điểm:', TIMES, ['any'])
console.log(dim('\n(Các trường tuỳ chọn mà app cũng dùng — Enter để bỏ qua)'))
let hours = ''
for (;;) {
  hours = (await ask('Giờ mở cửa (vd 07:00–17:00 hoặc 24/24)')).replace(/\s*-\s*/, '–')
  if (!hours || /^24\s*\/\s*24$/.test(hours) || /^\d{1,2}:\d{2}–\d{1,2}:\d{2}$/.test(hours)) break
  console.log(red('  Sai định dạng — dùng HH:MM–HH:MM hoặc 24/24 (để trống nếu không rõ).'))
}
const address = await ask('Địa chỉ')
const closedNote = await ask('Ngày nghỉ (vd "Không nghỉ", "Thứ 2")')

// ── xử lý ảnh ─────────────────────────────────────────────────────────────
let img, copyImg = null
const stagePaths = [REL_PLACES]
if (imgIn) {
  if (/^(https?:)?\/\//.test(imgIn)) img = imgIn
  else if (existsSync(resolve(imgIn)) && statSync(resolve(imgIn)).isFile()) {
    const ext = extname(imgIn).toLowerCase().replace('.jpeg', '.jpg')
    if (!['.webp', '.jpg', '.png'].includes(ext)) fail('Ảnh phải là .webp, .jpg hoặc .png.')
    const destName = id + ext
    copyImg = { from: resolve(imgIn), to: join(IMG_DIR, destName) }
    img = 'places/' + destName
    stagePaths.push('public/places/' + destName)
    if (statSync(copyImg.from).size > 200 * 1024) console.log(yellow('  ⚠ Ảnh > 200KB — nên nén (squoosh.app) để app tải nhanh.'))
  } else {
    const nm = imgIn.replace(/^\/?places\//, '')
    img = 'places/' + nm
    if (existsSync(join(IMG_DIR, nm))) stagePaths.push('public/places/' + nm)
    else console.log(yellow(`  ⚠ Không thấy file public/places/${nm} — vẫn lưu tên này, nhớ thêm ảnh sau.`))
  }
} else {
  const pre = ['.webp', '.jpg', '.png'].find((e) => existsSync(join(IMG_DIR, id + e)))
  if (pre) stagePaths.push('public/places/' + id + pre)
  else console.log(dim(`  (chưa có ảnh: app sẽ tự ẩn ô ảnh cho tới khi có public/places/${id}.webp)`))
}

// ── dựng dòng code theo đúng kiểu hiện có ─────────────────────────────────
const q = (s) => JSON.stringify(s)
const enums = (a) => '[' + a.map((x) => `'${x}'`).join(', ') + ']'
const parts = [
  `id:${q(id)}`, `name:${q(name)}`, `area:${q(area)}`, `lat:${lat}`, `lng:${lng}`, `type:${q(type)}`,
  `moods:${enums(moods)}`, `groups:${enums(groups)}`, `indoor:${indoor}`, `timeOfDay:${enums(timeOfDay)}`,
  `duration:${duration}`, `cost:${cost}`, `desc:${q(desc)}`, `badges:[${badges.map(q).join(', ')}]`, `tip:${q(tip)}`,
  ...(hours ? [`hours:${q(hours)}`] : []), ...(address ? [`address:${q(address)}`] : []),
  ...(closedNote ? [`closedNote:${q(closedNote)}`] : []), ...(img ? [`img:${q(img)}`] : []),
  ...(imgCredit ? [`imgCredit:${q(imgCredit)}`] : []),
]
const entry = `  { ${parts.join(', ')} },`

console.log(bold('\n── Sẽ thêm vào ' + REL_PLACES + ' ──'))
console.log(entry.length > 600 ? entry.slice(0, 600) + dim(' …(cắt bớt khi hiển thị)') : entry)
if (copyImg) console.log(dim(`+ copy ảnh → public/places/${img.replace('places/', '')}`))

if (DRY) { rl.close(); console.log(yellow('\n(--dry-run) Không ghi gì cả.')); process.exit(0) }
if (!YES && !(await askYesNo(bold('\nLưu' + (NO_GIT ? '' : ' + commit' + (NO_PUSH ? '' : ' + push')) + '?'), true))) { rl.close(); fail('Đã huỷ, chưa thay đổi gì.') }
rl.close()   // trả stdin lại cho git (nhập mật khẩu/token nếu cần)

// ── ghi file ──────────────────────────────────────────────────────────────
const next = src.slice(0, closeIdx) + entry + EOL + src.slice(closeIdx)
writeFileSync(PLACES_TS, next)
if (copyImg) copyFileSync(copyImg.from, copyImg.to)
console.log(green(`\n✓ Đã thêm ${id} — ${name} vào ${REL_PLACES}`))

const rollback = () => {
  writeFileSync(PLACES_TS, src)
  if (copyImg) rmSync(copyImg.to, { force: true })
  console.log(yellow('↩ Đã hoàn tác thay đổi.'))
}

if (RUN_TEST) {
  console.log(dim('Đang chạy npm test …'))
  try { execFileSync('npm', ['test', '--silent'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' }) }
  catch { rollback(); fail('Test thất bại — không commit.') }
}
if (NO_GIT) { console.log(dim('(--no-git) Bỏ qua add/commit/push.')); process.exit(0) }

// ── git add + commit (chỉ đúng các file của địa điểm này) ────────────────
try {
  git(['add', '--', ...stagePaths])
  git(['commit', '-F', '-', '--', ...stagePaths], { input: `feat(places): thêm ${name} (${id})\n` })
} catch (e) { rollback(); try { git(['reset', '-q', '--', ...stagePaths]) } catch { /* ignore */ } fail('git commit thất bại:\n' + gitErr(e)) }
console.log(green(`✓ Đã commit: ${tryGit(['log', '-1', '--format=%h %s'])}`))
if (NO_PUSH) { console.log(dim('(--no-push) Chưa push. Khi sẵn sàng: git push')); process.exit(0) }

// ── push ──────────────────────────────────────────────────────────────────
if (!branch || branch === 'HEAD') fail('Đang ở trạng thái detached HEAD — đã commit nhưng không push được. Hãy checkout một nhánh rồi push.')
const remotes = (tryGit(['remote']) || '').split(/\s+/).filter(Boolean)
if (!remotes.length) {
  console.log(yellow('⚠ Repo chưa có remote nên chưa push được. Chạy: git remote add origin <URL-GitHub> rồi git push -u origin ' + branch))
  process.exit(0)
}
const remote = remotes.includes('origin') ? 'origin' : remotes[0]
const hasUpstream = !!tryGit(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'])
const pushArgs = hasUpstream ? ['push'] : ['push', '-u', remote, branch]
const run = (a) => execFileSync('git', a, { cwd: ROOT, stdio: 'inherit' })

console.log(dim(`Đang push lên ${remote}/${branch} …`))
try { run(pushArgs) }
catch {
  console.log(yellow('\nPush bị từ chối (remote có commit mới hơn?) — thử git pull --rebase rồi push lại …'))
  try { run(['pull', '--rebase', ...(hasUpstream ? [] : [remote, branch])]); run(pushArgs) }
  catch {
    try { git(['rebase', '--abort']) } catch { /* không ở trong rebase */ }
    fail(`Không push được. Commit vẫn nằm trong máy bạn — hãy chạy "git pull --rebase" rồi "git push" thủ công (nếu xung đột ở ${REL_PLACES}, giữ cả hai dòng địa điểm).`)
  }
}
const url = tryGit(['remote', 'get-url', remote]) || remote
console.log(green(`\n✓ Đã push lên GitHub: ${url} (${branch})`))
console.log(dim('Nếu Vercel/Netlify nối với repo, bản mới sẽ tự deploy.'))
