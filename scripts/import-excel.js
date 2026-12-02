// 批量导入文件夹下所有 xlsx 剧本
const fs = require('fs');
const path = require('path');
const store = require('../server/store');
const { importFromExcel, generateCover } = require('../server/importer');

const dir = process.argv[2] || path.join(__dirname, '..', '..', 'o站剧本');

const files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.xlsx'));
console.log(`发现 ${files.length} 个 Excel 剧本文件`);

let ok = 0;
for (const f of files) {
  try {
    const script = importFromExcel(path.join(dir, f));
    generateCover(script, store.DIRS.uploads);
    store.saveScript(script);
    const stat = [
      script.entities.length + ' 实体',
      script.plotPoints.length + ' 剧情点',
      script.lexicon.length + ' 词条',
      script.randomMechanics.length + ' 随机机制',
    ].join(' / ');
    console.log(`✔ ${script.name}（${stat}）`);
    ok++;
  } catch (e) {
    console.error(`✘ ${f}: ${e.message}`);
  }
}
console.log(`完成：${ok}/${files.length}`);
