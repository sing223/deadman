import { readFileSync, writeFileSync } from 'node:fs'
const read = (file) => readFileSync(file, 'utf8')
const licenses = ['three', 'lucide', '@dimforge/rapier3d-compat']
  .map((pkg) => pkg + '\n' + read('node_modules/' + pkg + '/LICENSE'))
  .join('\n\n')
writeFileSync('dist/LICENSES.txt', licenses)
const html = read('dist/index.html')
  .replace(
    /<script type="module" crossorigin src="\.\/(assets\/[^"]+\.js)"><\/script>/,
    (_, file) =>
      '<script type="module">\n' +
      read('dist/' + file).replace(/<\/script/gi, '<\\/script') +
      '\n</script>',
  )
  .replace(
    /<link rel="stylesheet" crossorigin href="\.\/(assets\/[^"]+\.css)">/,
    (_, file) => '<style>' + read('dist/' + file) + '</style>',
  )
if (html.includes('./assets/')) throw Error('离线构建仍有外部资产，请检查 Vite 输出')
writeFileSync('dist/DeadMan-M2.html', html + '\n<!--\n' + licenses + '\n-->\n')
