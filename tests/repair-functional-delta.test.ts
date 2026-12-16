import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const seed = reviewCases[2]!.candidate
const instruction = '课程报名、余位计算与候补递补联动的管理工作台'
const count = {priority:'must',risk:'calculation',checkpoint:1,gap:'余位未扣减',change:'重算余位'}
const visual = {...count,risk:'outcome',gap:'余位数字被遮挡',change:'加宽显示区域'}
const width = {file:'css',find:'38rem',replace:'43rem'}

async function revise(edits:typeof width[], issues=[count], remaining:typeof issues=[]) {
  const replies = [seed,{issues},{edits},{issues:remaining}]
  const result = await createProduct({kind:'build',original:instruction,instruction,current:null,plan:instruction},
    async ()=>JSON.stringify(replies.shift()),new AbortController().signal)
  assert.equal(replies.length,0)
  assert.ok('files' in result)
  return result
}

test('复审漏报不能让宽度修改消除数据阻断',async()=>{
  for (const risk of ['calculation','isolation','persistence','outcome']) {
    const result = await revise([width],[{...count,risk}])
    assert.deepEqual(result.files,seed.files)
    assert.match(result.notes,/自动修改未采用.*人工验收/)
  }
})

test('跨文件的注释、格式、标题和内联样式仍未改变计算',async()=>{
  const result = await revise([width,
    {file:'js',find:"'input'",replace:'/* updated */ "input"'},
    {file:'js',find:'box.onchange',replace:"box.style.color = 'blue'; box.onchange"},
    {file:'html',find:'<h1>',replace:'<h1 style="color:red">新'},
  ])
  assert.deepEqual(result.files,seed.files)
  assert.match(result.notes,/换一组数字/)
})

test('表单约束和真实计算均可改变行为',async()=>{
  const html = await revise([{file:'html',find:'id="first"',replace:'id="first" disabled'}],
    [{...count,risk:'isolation',gap:'只读记录可编辑',change:'禁止修改'}])
  assert.match(html.files.html,/disabled/)
  const js = await revise([{file:'js',find:'box.onchange = () => {',
    replace:"box.onchange = () => { document.querySelector('#seats').value = box.checked ? 0 : 1;"}])
  assert.match(js.files.js,/#seats/)
})

test('只解除遮挡可保留样式修订，仍存在的计算问题继续提示',async()=>{
  for (const remaining of [[],[count]]) {
    const result = await revise([width],[visual,...remaining],remaining)
    assert.match(result.files.css,/43rem/)
    if (remaining.length) assert.match(result.notes,/已修订.*换一组数字/)
  }
})
