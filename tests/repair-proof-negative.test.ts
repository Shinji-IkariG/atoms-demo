import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const { candidate } = reviewCases[2]!
const instruction = '课程报名、余位计算与候补递补联动的管理工作台'
const count = { priority:'must', risk:'calculation', checkpoint:1, gap:'余位未扣减', change:'按初始余位扣减人数' }
const first = '<input type="checkbox" id="first">'
const seats = '<output id="seats">1</output>'

async function revise(find:string, replace:string, file='html', files=candidate.files, issue=count) {
  const replies = [{...candidate,files}, {issues:[issue]}, {edits:[{file,find,replace}]}, {issues:[]}]
  const result = await createProduct({kind:'build',original:instruction,instruction,current:null,plan:instruction},
    async () => JSON.stringify(replies.shift()), new AbortController().signal)
  assert.equal(replies.length,0)
  assert.ok('files' in result)
  return result
}

for (const wrapper of ['div','span class="row"','section style="padding:1rem"']) {
  test('包装未修改输入绑定 ' + wrapper, async () => {
    const result = await revise(first, '<'+wrapper+'>'+first+'</'+wrapper.split(' ')[0]+'>')
    assert.deepEqual(result.files,candidate.files)
    assert.match(result.notes,/自动修改未采用/)
  })
}

test('注释、括号与引号变化不能解除计算阻断', async () => {
  const result = await revise("'input:checked'", '/* selection */ ("input:checked")','js')
  assert.deepEqual(result.files,candidate.files)
})

test('移除单个校验约束仍可进入复审并被采纳', async () => {
  const required = first.replace('>', ' required>')
  const files = {...candidate.files,html:candidate.files.html.replace(first,required)}
  const result = await revise(required,first,'html',files,{...count,risk:'outcome',gap:'取消后无法保存',change:'允许空选保存'})
  assert.equal(result.files.html,candidate.files.html)
})

test('计算读取的 output 初始值发生变化', async () => {
  const files = {...candidate.files,js:"const initial = Number(document.getElementById('seats').value)\n"+
    candidate.files.js.replace('box.onchange = () => {', `box.onchange = () => {
    document.getElementById('seats').value = initial - document.querySelectorAll('input:checked').length`),
    html:candidate.files.html.replace(seats,seats.replace('1','0'))}
  const result = await revise(seats.replace('1','0'),seats,'html',files)
  assert.equal(result.files.html,candidate.files.html)
})

test('视觉问题允许仅增加包装', async () => {
  const html = '<div style="overflow:auto">'+first+'</div>'
  const result = await revise(first,html,'html',candidate.files,{...count,risk:'outcome',gap:'选项被遮挡',change:'允许滚动'})
  assert.ok(result.files.html.includes(html))
})

test('未被引用的余位文案不能证明计算改变', async () => {
  const result = await revise(seats,seats.replace('1','0'))
  assert.deepEqual(result.files,candidate.files)
})

test('父元素参与计算时保留包装差异', async () => {
  const files = {...candidate.files,js:candidate.files.js.replace('box.onchange = () => {', `box.onchange = () => {
    document.getElementById('seats').value = box.parentElement.tagName === 'SPAN' && box.checked ? 0 : 1`)}
  const replacement = '<span>'+first+'</span>'
  const result = await revise(first,replacement,'html',files)
  assert.ok(result.files.html.includes(replacement))
})
